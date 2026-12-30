import React, { useState, useMemo, useRef, useEffect } from "react";
import { 
  ClipboardList, Search, Filter, Calendar, Clock, AlertTriangle, 
  CheckCircle, RefreshCw, Printer, MessageCircle, User, Eye, 
  Trash2, MapPin, ArrowLeft, ArrowUpDown, ChevronRight, ShieldAlert,
  Sparkles, CheckCircle2, AlertCircle, ShoppingBag, Phone, X, Check, PackageCheck, Tag,
  Glasses, ChevronDown, ChevronUp, LayoutGrid, Table as TableIcon, CreditCard, DollarSign,
  ShieldCheck, XCircle, FileText, Receipt, FlaskConical, Layers, Link, Edit2, Users, Upload, Plus
} from "lucide-react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db, isConfigured } from "../firebase";
import PrintableOS from "./PrintableOS";
import PrintableLabOS from "./PrintableLabOS";
import PrintableReceipt from "./PrintableReceipt";
import { PrintableLabelModal } from "./PrintableLabel";
import EditOSModal from "./EditOSModal";
import { compressAttachmentFile, MAX_PDF_RAW_BYTES, isPdfUploadFile } from "./DocumentAttachmentInput";
import { estimateFirestoreDocBytes, FIRESTORE_SAFE_DOC_BYTES } from "../clientEditUtils";
import { resolveOSFinancials, resolveDistinctResponsible, resolveOSUnit, stripOSSubIndex, hasOSSubIndex } from "../reparcelamentoUtils";
import { isCashMovementMatchingOS, buildSyncedCashMovementFromSale } from "../cashShiftUtils";
import { isSameClient, normalizeSearchText } from "../firebaseSync";
import { findOSRelatedEntities, executeOSCascadeDeletion } from "../osDeletionUtils";
import { SocialMediaButtons, InstagramIcon, FacebookIcon, TikTokIcon, WhatsAppIcon } from './SocialMediaButtons';
import { buildInstagramUrl, buildFacebookUrl, buildTikTokUrl, buildWhatsAppUrl, formatSocialHandle } from '../socialUtils';
import {
  DEFAULT_ADJUSTMENT_ITEMS,
  ADJUSTMENT_OPTIONS_STORAGE_KEY,
  ADJUSTMENT_OPTIONS_METADATA_DOC,
  normalizeAdjustmentOptionsList,
  addAdjustmentOption,
  removeAdjustmentOption,
  extractOSDeliveryDates,
  buildDeliveryDatesPayload,
  buildSecondCheckPayload,
  clearSecondCheckPayload,
  isOSPendingDelivery,
  computeOSStats
} from '../osDeliveryUtils';

// Cores dos status no Semáforo: Azul (Aguardando Confirmação), Amarela (Pendente Correção), Roxa (Ajustada/Editada), Vermelha (No Lab) e Verde (Entregue)
export const OS_STATUS_CONFIG = {
  "Aguardando Confirmação": {
    label: "Aguardando Confirmação",
    color: "blue",
    badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/40 shadow-[0_0_12px_rgba(14,165,233,0.25)]",
    lightBadgeClass: "bg-sky-50 text-sky-800 border-sky-300 shadow-xs",
    dotClass: "bg-sky-500 animate-pulse",
    icon: "🔵"
  },
  "Pendente de Correção": {
    label: "Pendente de Correção",
    color: "yellow",
    badgeClass: "bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-[0_0_12px_rgba(245,158,11,0.25)]",
    lightBadgeClass: "bg-amber-50 text-amber-800 border-amber-300 shadow-xs",
    dotClass: "bg-amber-500 animate-pulse",
    icon: "🟡"
  },
  "Ajustada / Editada": {
    label: "Ajustada / Editada",
    color: "purple",
    badgeClass: "bg-purple-500/20 text-purple-200 border-purple-500/50 shadow-[0_0_14px_rgba(168,85,247,0.35)]",
    lightBadgeClass: "bg-purple-50 text-purple-800 border-purple-300 shadow-xs",
    dotClass: "bg-purple-500 animate-pulse",
    icon: "🟣"
  },
  "OS Ajustada": {
    label: "Ajustada / Editada",
    color: "purple",
    badgeClass: "bg-purple-500/20 text-purple-200 border-purple-500/50 shadow-[0_0_14px_rgba(168,85,247,0.35)]",
    lightBadgeClass: "bg-purple-50 text-purple-800 border-purple-300 shadow-xs",
    dotClass: "bg-purple-500 animate-pulse",
    icon: "🟣"
  },
  "Ajustada": {
    label: "Ajustada / Editada",
    color: "purple",
    badgeClass: "bg-purple-500/20 text-purple-200 border-purple-500/50 shadow-[0_0_14px_rgba(168,85,247,0.35)]",
    lightBadgeClass: "bg-purple-50 text-purple-800 border-purple-300 shadow-xs",
    dotClass: "bg-purple-500 animate-pulse",
    icon: "🟣"
  },
  "Editada": {
    label: "Ajustada / Editada",
    color: "purple",
    badgeClass: "bg-purple-500/20 text-purple-200 border-purple-500/50 shadow-[0_0_14px_rgba(168,85,247,0.35)]",
    lightBadgeClass: "bg-purple-50 text-purple-800 border-purple-300 shadow-xs",
    dotClass: "bg-purple-500 animate-pulse",
    icon: "🟣"
  },
  "No Laboratório": {
    label: "No Laboratório",
    color: "red",
    badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/40 shadow-[0_0_12px_rgba(244,63,94,0.2)]",
    lightBadgeClass: "bg-rose-50 text-rose-800 border-rose-300 shadow-xs",
    dotClass: "bg-rose-500",
    icon: "🔴"
  },
  "Aguardando Lente": {
    label: "Aguardando Lente",
    color: "red",
    badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/40 shadow-[0_0_12px_rgba(244,63,94,0.2)]",
    lightBadgeClass: "bg-rose-50 text-rose-800 border-rose-300 shadow-xs",
    dotClass: "bg-rose-500",
    icon: "🔴"
  },
  "Em Produção": {
    label: "Em Produção / Montagem",
    color: "yellow",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/40 shadow-[0_0_12px_rgba(245,158,11,0.2)]",
    lightBadgeClass: "bg-amber-50 text-amber-800 border-amber-300 shadow-xs",
    dotClass: "bg-amber-500",
    icon: "🟡"
  },
  "Pronto para Retirada": {
    label: "Pronto para Retirada",
    color: "yellow",
    badgeClass: "bg-yellow-500/15 text-yellow-300 border-yellow-500/40 shadow-[0_0_12px_rgba(234,179,8,0.2)]",
    lightBadgeClass: "bg-yellow-50 text-yellow-800 border-yellow-400 shadow-xs",
    dotClass: "bg-yellow-500 animate-pulse",
    icon: "🟡"
  },
  "Pendente de Entrega": {
    label: "Pendente de Entrega",
    color: "white",
    badgeClass: "bg-white text-slate-900 border-slate-300 shadow-sm",
    lightBadgeClass: "bg-slate-900 text-white border-slate-900 shadow-sm",
    dotClass: "bg-white animate-pulse",
    icon: "⚪"
  },
  "Entregue": {
    label: "Entregue ao Cliente",
    color: "green",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40 shadow-[0_0_12px_rgba(16,185,129,0.2)]",
    lightBadgeClass: "bg-emerald-50 text-emerald-800 border-emerald-300 shadow-xs",
    dotClass: "bg-emerald-500",
    icon: "🟢"
  },
  "Cancelada": {
    label: "Cancelada",
    color: "red",
    badgeClass: "bg-slate-700/40 text-slate-400 border-slate-600/40",
    lightBadgeClass: "bg-slate-100 text-slate-600 border-slate-300",
    dotClass: "bg-slate-500",
    icon: "⚫"
  }
};

const parseCurrency = (val) => {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  let str = String(val).replace(/R\$\s?/g, '').trim();
  if (!str) return 0;
  if (str.includes(',')) {
    str = str.replace(/\./g, '').replace(',', '.');
  }
  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
};

const formatMoney = (val) => {
  if (val === null || val === undefined || val === '') return '0,00';
  if (typeof val === 'number') {
    return isNaN(val) ? '0,00' : val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  let str = String(val).replace(/R\$\s?/g, '').trim();
  if (!str) return '0,00';
  if (str.includes(',')) {
    str = str.replace(/\./g, '').replace(',', '.');
  }
  const num = parseFloat(str);
  return isNaN(num) ? '0,00' : num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const formatDate = (val) => {
  if (!val) return '—';
  if (val instanceof Date) return val.toLocaleDateString('pt-BR');
  if (typeof val === 'number' && val > 30000 && val < 60000) {
    const d = new Date((val - 25569) * 86400 * 1000);
    return d.toLocaleDateString('pt-BR');
  }
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-');
    return `${d}/${m}/${y}`;
  }
  return s;
};

const formatCPF_CNPJ = (val) => {
  if (!val) return '';
  const clean = String(val).replace(/\D/g, '');
  if (clean.length === 11) {
    return clean.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }
  if (clean.length === 14) {
    return clean.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  }
  return String(val);
};

export const toIsoDate = (val) => {
  if (!val) return new Date().toISOString().split('T')[0];
  if (val instanceof Date) return val.toISOString().split('T')[0];
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (s.includes('/')) {
    const parts = s.split('/');
    if (parts.length === 3) return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
  }
  return s;
};

const toInputDateValue = (val) => {
  if (!val) return '';
  if (val instanceof Date && !isNaN(val.getTime())) return val.toISOString().split('T')[0];
  const s = String(val).trim();
  if (!s || s === '—' || s === '-') return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    const [d, m, y] = s.split('/');
    return `${y}-${m}-${d}`;
  }
  return '';
};

export const cleanBoletoDisplay = (val) => {
  if (!val) return '';
  return String(val)
    .replace(/(^|[^\p{L}])Boleto\s*(?:da\s*Loja\s*)?(?:\/|\s+)?\s*Carn[eê]s?(?!\p{L})/gui, '$1Boleto')
    .replace(/(^|[^\p{L}])Carn[eê]s?\s*(?:\/|\s+)?\s*Boleto(?!\p{L})/gui, '$1Boleto')
    .replace(/(^|[^\p{L}])Boleto\s+Banc[aá]rio\s*(?:\/\s*Carn[eê]s?)?(?!\p{L})/gui, '$1Boleto')
    .replace(/(^|[^\p{L}])Boleto\s+da\s+Loja(?!\p{L})/gui, '$1Boleto')
    .replace(/(^|[^\p{L}])Carn[eê]s?(?!\p{L})/gui, '$1Boleto');
};

// Parser seguro para campos JSON legados (impede que 1 registro corrompido derrube toda a Gestão de OS)
const safeParseJsonArray = (val) => {
  if (Array.isArray(val)) return val;
  if (typeof val !== 'string') return [];
  const trimmed = val.trim();
  if (!trimmed || (!trimmed.startsWith('[') && !trimmed.startsWith('{'))) return [];
  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const getLocalIsoDate = (d = new Date()) => {
  const dt = d instanceof Date && !isNaN(d.getTime()) ? d : new Date();
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

// Filtro estrito para garantir que parcelas de vendas, reparcelamentos ou duplicatas financeiras NÃO apareçam de jeito algum na área de Gestão de OS,
// sem jamais ocultar uma OS real (mesmo reparcelada ou vinda de planilha legada com coluna de vencimento ou detalhe citando "parcela")!
export const isInstallmentRow = (sale) => {
  if (!sale) return false;
  if (
    sale.isInstallmentReceipt === true || sale.isInstallment === true || sale.isParcelaReceipt === true
  ) {
    return true;
  }

  const hasExplicitOSProduct = Boolean(
    sale['ARMAÇÃO'] || sale['ARMACAO'] || sale['Armação'] ||
    sale['LENTE'] || sale['Lente'] ||
    (sale['OD_ESF'] || sale['OE_ESF'] || sale['odEsf'] || sale['oeEsf'])
  );

  if (
    sale['PARCELA'] || sale.parcela || sale['NUMERO_PARCELA'] ||
    sale['PARCELA_NUM'] || sale['N_PARCELA'] || sale['NUM_PARCELA']
  ) {
    return true;
  }

  const tipo = String(sale['TIPO'] || sale['Tipo'] || sale['TIPO_REGISTRO'] || sale['TIPO_OPERACAO'] || '').toUpperCase();
  if (
    tipo.includes('PARCELA') || tipo === 'DUPLICATA' || tipo === 'CARNE' ||
    tipo === 'CARNÊ' || tipo === 'BOLETO' || tipo === 'RECEBIMENTO' ||
    tipo.includes('REPARC')
  ) {
    return true;
  }

  const doc = String(sale['DOCUMENTO'] || sale['Documento'] || sale['DOC'] || '').toLowerCase();
  if (
    doc.includes('parcela') || doc.includes('duplicata') || doc.includes('reparc') ||
    doc.includes('saldo a receber') || doc.includes('mensalidade') || doc.includes('boleto')
  ) {
    return true;
  }
  if (/boleto\s*\d+\s*(?:\/|de)\s*\d+/i.test(doc)) return true;
  if (/\b\d+\s*\/\s*\d+\b/.test(doc)) return true;

  // Se for uma OS óptica real (com armação/lente/grau), não oculta só por ter sido reparcelada, ter coluna legada de vencimento ou citar "parcela" em DETALHES
  if (!hasExplicitOSProduct) {
    if (
      sale['REPARCELADO_EM'] || sale['ORIGEM_REPARCELAMENTO'] ||
      sale['DATA_VENCIMENTO'] || sale['DATA VENCIMENTO'] || sale['VENCIMENTO']
    ) {
      return true;
    }
  }

  const desc = String(sale['DESCRICAO'] || sale['Descricao'] || sale['HISTORICO'] || (!hasExplicitOSProduct ? (sale['DETALHES'] || '') : '')).toLowerCase();
  if (
    desc.includes('parcela') || desc.includes('duplicata') || desc.includes('reparc') ||
    desc.includes('mensalidade') || desc.includes('quitação') || desc.includes('quitacao')
  ) {
    return true;
  }
  if (/boleto\s*\d+\s*(?:\/|de)\s*\d+/i.test(desc)) return true;

  const prod = String(sale['PRODUTO'] || sale['Produto'] || '').toLowerCase();
  if (
    /^parcela\s*\d+/i.test(prod) || /^duplicata\s*\d+/i.test(prod) ||
    /^boleto\s*\d+/i.test(prod) || prod.includes('reparcelamento') || prod.includes('mensalidade') ||
    prod.includes('recebimento') || prod.includes('quitação') || prod.includes('quitacao')
  ) {
    return true;
  }
  if (/boleto\s*\d+\s*(?:\/|de)\s*\d+/i.test(prod)) return true;

  const fp = String(sale['FORMA DE PAGAMENTO'] || sale['FORMA'] || sale['FORMA_PAGTO'] || '').toLowerCase();
  if (/^parcela\s*\d+/i.test(fp)) return true;

  return false;
};

// Limpa formas de pagamento para exibição limpa na Gestão de OS (omitindo parcelas e datas de vencimento de boletos na área operacional)
export const cleanPaymentMethodForOS = (val) => {
  if (!val) return '';
  const standardized = cleanBoletoDisplay(val);
  let cleaned = String(standardized)
    // Remove qualquer parênteses com vencimentos, parcelas ou datas (BR ou ISO): ex: (1ª 10/11/2026...), (6x de R$ 119,83 | Venc: 1ª 2026-11-08...)
    .replace(/\s*\([^)]*(?:parcela|\d+ª|\d+x|\d{2}\/\d{2}|\d{4}-\d{2}-\d{2}|venc|vencimento)[^)]*\)/gi, '')
    // Remove qualquer bloco de vencimentos solto pós-pipe: ex | Venc: ...
    .replace(/\|\s*Venc:[^:\n)]*/gi, '')
    // Remove listas de datas de parcelas soltas (ex: 1ª 2026-11-08, 2ª 10/12/2026)
    .replace(/\b\d+ª\s*(?:\d{2}\/\d{2}(?:\/\d{2,4})?|\d{4}-\d{2}-\d{2})[,;\s]*/gi, '')
    // Remove detalhamento pós-hífen de parcelas
    .replace(/\s*-\s*\d+ª\s*parcela[^\n,]*/gi, '')
    // Remove "3x de R$ 150,00", "3x", "4 parcelas" vinculados a Boleto
    .replace(/Boleto\s*(?:em\s*)?\d+x\s*(?:de\s*)?(?:R?\$?\s*[\d.,]+)?/gi, 'Boleto')
    .replace(/Boleto\s*-\s*\d+x/gi, 'Boleto')
    .replace(/Boleto\s*(?:em\s*)?\d+\s*parcelas?/gi, 'Boleto')
    // Remove valores extras anexados após dois pontos em Boleto: ex "Boleto: R$ 450,00" -> "Boleto"
    .replace(/Boleto\s*:\s*R?\$?\s*[\d.,]+/gi, 'Boleto')
    // Remove qualquer "parcelas: ..." ou quebras com parcela
    .replace(/parcelas?:\s*[^;\n]+/gi, '')
    .replace(/\n.*parcela.*/gi, '')
    // Remove fragmentos soltos de multiplicador de parcelas
    .replace(/\b\d+x\s*(?:de\s*)?R?\$?\s*[\d.,]+/gi, '')
    .replace(/\b\d+x\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Limpa possíveis pontuações soltas nas extremidades
  cleaned = cleaned.replace(/^[\s,+|:\-]+|[\s,+|:\-]+$/g, '').trim();

  if (cleaned) return cleaned;
  return /boleto|carn[eê]/i.test(String(standardized)) ? 'Boleto' : String(standardized).trim();
};

export const extractOrderInstallments = (order) => {
  if (!order) return [];
  let parcelas = [];
  try {
    if (order.raw?.PARCELAS_JSON) {
      parcelas = typeof order.raw.PARCELAS_JSON === 'string' ? JSON.parse(order.raw.PARCELAS_JSON) : order.raw.PARCELAS_JSON;
    } else if (order.parcelasJson) {
      parcelas = typeof order.parcelasJson === 'string' ? JSON.parse(order.parcelasJson) : order.parcelasJson;
    } else if (order.raw?.parcelas && Array.isArray(order.raw.parcelas)) {
      parcelas = order.raw.parcelas;
    } else if (order.parcelas && Array.isArray(order.parcelas)) {
      parcelas = order.parcelas;
    }
  } catch (err) {
    console.warn('Erro ao ler parcelas da OS:', err);
  }

  if (Array.isArray(parcelas) && parcelas.length > 0) {
    return parcelas;
  }

  // Auto-reconstrução a partir de formasPagamento se for Boleto
  const fpTexto = String(order.formasPagamento || order.raw?.FORMAS_PAGAMENTO || order.raw?.FORMA_PAGTO || order.raw?.MEIO_PAGAMENTO || '');
  const isBoleto = /boleto|carnê|carne/i.test(fpTexto);
  if (isBoleto) {
    const matchX = fpTexto.match(/(\d+)x\s*(?:de\s*)?R?\$?\s*([\d.,]+)/i);
    const vencListMatch = [...fpTexto.matchAll(/(\d+)ª\s*(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})/g)];
    const dateMap = {};
    vencListMatch.forEach(m => {
      dateMap[parseInt(m[1], 10)] = toIsoDate(m[2]);
    });

    if (matchX) {
      const numParcelas = parseInt(matchX[1], 10) || 1;
      const valorUnitario = parseCurrency(matchX[2]);
      if (numParcelas >= 1 && valorUnitario > 0) {
        const generated = [];
        for (let i = 1; i <= numParcelas; i++) {
          generated.push({
            numero: i,
            totalParcelas: numParcelas,
            valor: formatMoney(valorUnitario),
            vencimento: dateMap[i] || ''
          });
        }
        return generated;
      }
    } else {
      const restVal = parseCurrency(order.restante) || Math.max(0, parseCurrency(order.valorTotal) - parseCurrency(order.valorEntrada));
      if (restVal > 0) {
        return [{
          numero: 1,
          totalParcelas: 1,
          valor: formatMoney(restVal),
          vencimento: dateMap[1] || toIsoDate(order.dtEntrega) || ''
        }];
      }
    }
  }

  return [];
};

const getDeadlineInfo = (dtEntrega, status) => {
  if (!dtEntrega || status === "Entregue" || status === "Cancelada") return null;
  const s = String(dtEntrega).trim();
  let dStr = s;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    const [d, m, y] = s.split('/');
    dStr = `${y}-${m}-${d}`;
  }
  const deliveryDate = new Date(dStr + "T23:59:59");
  if (isNaN(deliveryDate.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(deliveryDate);
  target.setHours(0, 0, 0, 0);
  const diffTime = target.getTime() - today.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return { isDelayed: true, diffDays, text: `Atrasada há ${Math.abs(diffDays)} dia(s)` };
  } else if (diffDays === 0) {
    return { isDelayed: false, diffDays, text: "Previsto para HOJE" };
  } else if (diffDays === 1) {
    return { isDelayed: false, diffDays, text: "Previsto para amanhã" };
  } else {
    return { isDelayed: false, diffDays, text: `Faltam ${diffDays} dias` };
  }
};

export const isMatchingOS = (inv, targetOs) => {
  if (!inv || !targetOs) return false;
  const target = String(targetOs).trim().toLowerCase();
  if (!target || target === '—') return false;
  const targetPure = target.replace(/^os-?/i, '');
  const vOS = String(inv.VENDA_OS || inv.venda_os || inv.OS || inv.os || '').trim().toLowerCase();
  if (vOS) {
    if (vOS === target || vOS.replace(/^os-?/i, '') === targetPure) return true;
  }
  const doc = String(inv.DOCUMENTO || inv.documento || '').toLowerCase();
  const desc = String(inv.DESCRICAO || inv.descricao || '').toLowerCase();
  if (targetPure && (doc.includes(`os #${targetPure}`) || doc.includes(`os ${targetPure}`) || doc.includes(`os-${targetPure}`) || desc.includes(`os #${targetPure}`) || desc.includes(`os ${targetPure}`) || desc.includes(`os-${targetPure}`))) {
    return true;
  }
  return doc.includes(target) || desc.includes(target);
};

// 🔎 Busca resiliente para Gestão de OS: aceita pontuação livre em OS (#CAJ-050 / CAJ050 / CAJ 050),
// busca por tokens ("joao silva" encontra "João da Silva") e fallback completo de CPF/telefone em order.raw
const compactSearchCode = (val) => String(val || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const matchesSearchQuery = (order, rawQuery) => {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return true;

  const q = normalizeSearchText(trimmed);
  const tokens = q.split(/\s+/).filter(Boolean);
  const compactQ = compactSearchCode(trimmed);
  const cleanQ = trimmed.replace(/\D/g, '');

  const linkedList = Array.isArray(order.allLinkedOS) ? order.allLinkedOS : [];
  const textParts = [
    order.osNumber,
    order.clientName,
    order.titularClientName,
    order.pacienteNome,
    order.responsavelNome,
    order.boletoPagadorNome,
    order.clientData?.['Responsável'],
    order.clientData?.['Nome Responsável'],
    order.clientData?.['Responsável Legal'],
    order.clientData?.['RESPONSAVEL'],
    order.raw?.['RESPONSAVEL_NOME'],
    order.raw?.['RESPONSAVEL_LEGAL'],
    order.raw?.['RESPONSAVEL'],
    order.raw?.['Responsável'],
    order.raw?.['BOLETO_PAGADOR_NOME'],
    order.product,
    order.unit,
    order.armacao,
    order.lente,
    order.medico,
    order.status,
    order.laboratorio,
    order.voucher,
    order.saleId,
    order.parentSaleId,
    ...linkedList,
    order.instagram,
    order.facebook,
    order.tiktok,
    order.responsavelInstagram,
    order.responsavelFacebook,
    order.responsavelTiktok
  ];

  const haystack = normalizeSearchText(textParts.filter(Boolean).join(' '));
  if (tokens.length > 0 && tokens.every(tok => haystack.includes(tok))) {
    return true;
  }

  if (compactQ.length >= 2) {
    const codeTargets = [
      order.osNumber,
      order.voucher,
      order.saleId,
      order.parentSaleId,
      ...linkedList
    ];
    if (codeTargets.some(val => compactSearchCode(val).includes(compactQ))) {
      return true;
    }
  }

  if (cleanQ.length >= 3) {
    const docTargets = [
      order.clientCPF,
      order.raw?.CLIENTE_CPF,
      order.raw?.['CPF / CNPJ'],
      order.raw?.CPF,
      order.clientPhone,
      order.raw?.TELEFONE,
      order.raw?.['TELEFONE CLIENTE'],
      order.responsavelCpf,
      order.boletoPagadorCpf,
      order.clientData?.['Responsável CPF'],
      order.clientData?.['RESPONSAVEL_CPF'],
      order.raw?.['RESPONSAVEL_CPF'],
      order.raw?.['BOLETO_PAGADOR_CPF'],
      order.clientData?.['Responsável WhatsApp'],
      order.clientData?.['Responsável Telefone'],
      order.clientData?.['TELEFONE_RESPONSAVEL'],
      order.raw?.['TELEFONE_RESPONSAVEL']
    ];
    if (docTargets.some(val => String(val || '').replace(/\D/g, '').includes(cleanQ))) {
      return true;
    }
  }

  return false;
};

const OSManagement = ({ 
  data = {}, 
  salesData = [], 
  clientsData = [], 
  currentUser, 
  onAddRow,
  onAddBatch,
  onUpdateRow, 
  onDeleteRow, 
  onClearFinancialAndOS,
  onForceResync,
  onBack 
}) => {
  const normalizedUserRole = String(currentUser?.role || '').trim().toLowerCase();
  const isAdmin = ["admin", "administrativo"].includes(normalizedUserRole);
  const isVendedor = normalizedUserRole === 'vendedor';

  const [selectedUnit, setSelectedUnit] = useState("ALL");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState("cards"); // 'cards' (informações abaixo) por padrão!
  const [collapsedOrders, setCollapsedOrders] = useState({});
  const [osDataForPrint, setOsDataForPrint] = useState(null);
  const [printClient, setPrintClient] = useState(null);
  const [osDataForLabPrint, setOsDataForLabPrint] = useState(null);
  const [printLabClient, setPrintLabClient] = useState(null);
  const [labelModalData, setLabelModalData] = useState(null);
  const [receiptPrintData, setReceiptPrintData] = useState(null);

  // Modal de Conferência Financeira & Aprovação de OS (Semáforo Azul)
  const [approvalModalOrder, setApprovalModalOrder] = useState(null);
  const [isApproving, setIsApproving] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [successToast, setSuccessToast] = useState('');

  const handleManualSyncCloud = async () => {
    if (typeof onForceResync !== 'function' || isSyncingCloud) return;
    setIsSyncingCloud(true);
    try {
      const res = await onForceResync();
      if (res?.ok) {
        const clientesCount = res?.results?.CLIENTES_CADASTRADOS?.count ?? clientsData.length;
        const vendasCount = res?.results?.Registro_Vendas?.count ?? salesData.length;
        setSuccessToast(`Nuvem sincronizada! (${clientesCount} clientes • ${vendasCount} vendas)`);
        setTimeout(() => setSuccessToast(''), 4500);
      } else if (res?.error === 'offline') {
        setSuccessToast('Sem conexão com a internet para sincronizar agora.');
        setTimeout(() => setSuccessToast(''), 4000);
      } else if (res?.error === 'quota_circuit_breaker') {
        setSuccessToast('Proteção de cota ativa. Aguarde alguns minutos e tente novamente.');
        setTimeout(() => setSuccessToast(''), 4500);
      } else {
        setSuccessToast('Não foi possível ressincronizar agora. Tente novamente.');
        setTimeout(() => setSuccessToast(''), 4000);
      }
    } catch {
      setSuccessToast('Erro ao sincronizar dados com a nuvem.');
      setTimeout(() => setSuccessToast(''), 4000);
    } finally {
      setIsSyncingCloud(false);
    }
  };

  // Modal Formulário Lab
  const [labModalOrder, setLabModalOrder] = useState(null);
  const [labFormData, setLabFormData] = useState({});

  // Modal de Gestão de Entrega / Baixa de Entrega ao Cliente (Somente Admin)
  const [deliveryModalOrder, setDeliveryModalOrder] = useState(null);
  const [deliveryModalMode, setDeliveryModalMode] = useState('manage'); // 'manage' | 'complete'
  const [deliveryForecastInput, setDeliveryForecastInput] = useState('');
  const [deliveryArrivalInput, setDeliveryArrivalInput] = useState('');
  const [deliveryDateInput, setDeliveryDateInput] = useState('');
  const [deliveryReceiverInput, setDeliveryReceiverInput] = useState('Próprio Cliente');
  const [deliveryNotesInput, setDeliveryNotesInput] = useState('');
  const [deliveryAutoReadyOnArrival, setDeliveryAutoReadyOnArrival] = useState(true);

  // Modal de Exclusão de OS com Opção de Apagar ou Manter Dívidas
  const [deleteModalData, setDeleteModalData] = useState(null); // { order, entities }
  const [deleteDebtChoice, setDeleteDebtChoice] = useState(true); // true = apagar dívida, false = manter dívida
  const [isDeletingOS, setIsDeletingOS] = useState(false);

  // Modal de Edição Completa da OS diretamente na Gestão de OS
  const [editingOrder, setEditingOrder] = useState(null);

  // Filtros Avançados: Datas & Confirmação de OS
  const [dateFilterPreset, setDateFilterPreset] = useState("ALL"); // 'ALL', 'TODAY', 'WEEK', 'MONTH', 'LAST_MONTH', 'CUSTOM'
  const [dateFilterStart, setDateFilterStart] = useState("");
  const [dateFilterEnd, setDateFilterEnd] = useState("");
  const [dateFilterField, setDateFilterField] = useState("dtVenda"); // 'dtVenda' | 'dtEntrega' | 'dtChegada' | 'dtRetirada'
  const [confirmationFilter, setConfirmationFilter] = useState("ALL"); // 'ALL', 'PENDING', 'CONFIRMED', 'ADJUSTMENT'

  // Modal de Solicitação de Ajuste (Amarelo 🟡) - Admin Only
  const [adjustmentModalOrder, setAdjustmentModalOrder] = useState(null);
  const [selectedAdjustmentItems, setSelectedAdjustmentItems] = useState([]);
  const [adjustmentReasonText, setAdjustmentReasonText] = useState("");
  const [isSavingAdjustment, setIsSavingAdjustment] = useState(false);
  const [adjustmentOptions, setAdjustmentOptions] = useState(() => {
    try {
      const saved = localStorage.getItem(ADJUSTMENT_OPTIONS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return normalizeAdjustmentOptionsList(parsed);
      }
    } catch {
      // Fallback para lista padrão
    }
    return [...DEFAULT_ADJUSTMENT_ITEMS];
  });
  const [newAdjustmentItemText, setNewAdjustmentItemText] = useState("");
  const [adjustmentOptionFeedback, setAdjustmentOptionFeedback] = useState("");

  // Carrega opções personalizadas de ajuste do Firestore (_METADATA/os_adjustment_options)
  useEffect(() => {
    let active = true;
    if (!isConfigured || !db) return;
    (async () => {
      try {
        const ref = doc(db, "_METADATA", ADJUSTMENT_OPTIONS_METADATA_DOC);
        const snap = await getDoc(ref);
        if (active && snap.exists()) {
          const dataDoc = snap.data();
          if (Array.isArray(dataDoc?.items)) {
            const normalized = normalizeAdjustmentOptionsList(dataDoc.items);
            setAdjustmentOptions(normalized);
            try {
              localStorage.setItem(ADJUSTMENT_OPTIONS_STORAGE_KEY, JSON.stringify(normalized));
            } catch {}
          }
        }
      } catch (err) {
        console.warn("Aviso ao carregar opções de ajuste do Firestore:", err);
      }
    })();
    return () => { active = false; };
  }, []);

  // Modal de Conferência de Dados do Cliente, Responsável & Documentos
  const [auditModalOrder, setAuditModalOrder] = useState(null);
  const [auditImagePreview, setAuditImagePreview] = useState(null);
  const [isUploadingReceita, setIsUploadingReceita] = useState(false);
  const auditReceitaInputRef = useRef(null);

  const handleAuditReceitaFileChange = async (e, order, auditClient) => {
    const file = e.target.files?.[0];
    if (!file || !order) return;

    if (isPdfUploadFile(file) && file.size > MAX_PDF_RAW_BYTES) {
      const sizeKB = Math.round(file.size / 1024);
      alert(`O arquivo PDF possui ${sizeKB} KB. O limite máximo para PDF é 650 KB. Converta para foto/imagem (JPG/PNG) ou comprima o PDF antes de anexar.`);
      if (auditReceitaInputRef.current) auditReceitaInputRef.current.value = '';
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
      alert(`O arquivo selecionado possui ${sizeMB}MB. O limite máximo de entrada é de 8MB.`);
      if (auditReceitaInputRef.current) auditReceitaInputRef.current.value = '';
      return;
    }

    setIsUploadingReceita(true);
    try {
      const base64 = await compressAttachmentFile(file);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const sheetName = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';

      const updatedSale = {
        ...(order.raw || {}),
        RECEITA_FOTO: base64,
        FOTO_RECEITA: '',
        'Foto da Receita': '',
        fotoReceita: '',
        updatedAt: nowIso,
        _updatedAtMs: nowMs
      };

      const estimatedSaleBytes = estimateFirestoreDocBytes(updatedSale);
      if (estimatedSaleBytes > FIRESTORE_SAFE_DOC_BYTES) {
        alert(`O anexo ultrapassou o limite seguro de armazenamento (${Math.round(estimatedSaleBytes / 1024)} KB / 950 KB). Tente uma foto menor.`);
        return;
      }

      if (onUpdateRow && order.raw) {
        const res = await onUpdateRow(sheetName, order.raw, updatedSale);
        if (res && res.ok === false) {
          alert(`Não foi possível salvar a receita na OS: ${res.error || 'erro de sincronização.'}`);
          return;
        }
      }

      let updatedClient = null;
      const isRealClient = Boolean(
        auditClient &&
        auditClient !== order.raw &&
        (auditClient.id || auditClient._id) &&
        Array.isArray(clientsData) &&
        clientsData.some(c => c === auditClient || (auditClient.id && c.id === auditClient.id))
      );
      if (isRealClient && onUpdateRow) {
        const candidateClient = {
          ...auditClient,
          'Foto da Receita': base64,
          RECEITA_FOTO: '',
          FOTO_RECEITA: '',
          fotoReceita: '',
          updatedAt: nowIso,
          _updatedAtMs: nowMs
        };
        if (estimateFirestoreDocBytes(candidateClient) <= FIRESTORE_SAFE_DOC_BYTES) {
          await onUpdateRow('CLIENTES_CADASTRADOS', auditClient, candidateClient);
          updatedClient = candidateClient;
        }
      }

      setAuditModalOrder((prev) =>
        prev
          ? {
              ...prev,
              raw: updatedSale,
              clientData: updatedClient || prev.clientData,
              matchedClient: updatedClient || prev.matchedClient
            }
          : prev
      );
      setSuccessToast('✅ Receita médica anexada e salva com sucesso!');
      setTimeout(() => setSuccessToast(''), 3500);
    } catch (err) {
      console.error('Erro ao anexar receita médica:', err);
      alert('Não foi possível processar o arquivo da receita. Tente outra imagem JPG, PNG ou PDF.');
    } finally {
      setIsUploadingReceita(false);
      if (auditReceitaInputRef.current) auditReceitaInputRef.current.value = '';
    }
  };

  const handleAuditReceitaRemove = async (order, auditClient) => {
    if (!order) return;
    if (!window.confirm('Deseja remover a receita médica anexada nesta OS?')) return;

    setIsUploadingReceita(true);
    try {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const sheetName = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';

      const updatedSale = {
        ...(order.raw || {}),
        RECEITA_FOTO: '',
        FOTO_RECEITA: '',
        'Foto da Receita': '',
        fotoReceita: '',
        updatedAt: nowIso,
        _updatedAtMs: nowMs
      };

      if (onUpdateRow && order.raw) {
        await onUpdateRow(sheetName, order.raw, updatedSale);
      }

      let updatedClient = null;
      const isRealClient = Boolean(
        auditClient &&
        auditClient !== order.raw &&
        (auditClient.id || auditClient._id) &&
        Array.isArray(clientsData) &&
        clientsData.some(c => c === auditClient || (auditClient.id && c.id === auditClient.id))
      );
      if (isRealClient && onUpdateRow) {
        const candidateClient = {
          ...auditClient,
          'Foto da Receita': '',
          RECEITA_FOTO: '',
          FOTO_RECEITA: '',
          fotoReceita: '',
          updatedAt: nowIso,
          _updatedAtMs: nowMs
        };
        await onUpdateRow('CLIENTES_CADASTRADOS', auditClient, candidateClient);
        updatedClient = candidateClient;
      }

      setAuditModalOrder((prev) =>
        prev
          ? {
              ...prev,
              raw: updatedSale,
              clientData: updatedClient || prev.clientData,
              matchedClient: updatedClient || prev.matchedClient
            }
          : prev
      );
      setSuccessToast('Receita médica removida da OS.');
      setTimeout(() => setSuccessToast(''), 3000);
    } catch (err) {
      console.error('Erro ao remover receita médica:', err);
      alert('Não foi possível remover a receita médica.');
    } finally {
      setIsUploadingReceita(false);
    }
  };

  const handleSaveEditedOS = async (finalizedRow) => {
    if (!editingOrder) return;
    const rawSaleBase = editingOrder.raw || editingOrder;
    const liveSalesPool = salesData.length > 0 ? salesData : (data?.['Registro_Vendas'] || data?.['BD MARKETING'] || []);
    const rawSale = (rawSaleBase?.id && Array.isArray(liveSalesPool)
      ? liveSalesPool.find(s => s && (s.id === rawSaleBase.id || s._id === rawSaleBase.id))
      : null) || rawSaleBase;
    const sheetName = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';

    const oldOSNum = String(editingOrder.osNumber || rawSale['OS DA VENDA'] || rawSale['OS'] || rawSale['VENDA_OS'] || '').trim();
    const newOSNum = String(finalizedRow['OS DA VENDA'] || finalizedRow['OS'] || finalizedRow.numeroOS || '').trim();
    const isOSRenamed = Boolean(oldOSNum && newOSNum && oldOSNum !== '—' && oldOSNum.toLowerCase() !== newOSNum.toLowerCase());

    // 0. Salva a linha da OS PRIMEIRO — se falhar no Firestore, aborta sem corromper CONTAS_RECEBER / FLUXO_CAIXA / CLIENTES
    if (onUpdateRow) {
      const saveRes = await onUpdateRow(sheetName, rawSale, finalizedRow);
      if (saveRes && saveRes.ok === false) {
        alert(`Não foi possível salvar as alterações da OS: ${saveRes.error || 'erro ao gravar no banco de dados.'}`);
        return;
      }
    }

    // 0.1. Se o número da OS foi alterado em uma venda Multi-OS, atualiza o allLinkedOS das OSs irmãs
    if (isOSRenamed && onUpdateRow && Array.isArray(liveSalesPool)) {
      const oldLower = oldOSNum.toLowerCase();
      const siblings = liveSalesPool.filter(s => {
        if (!s || s === rawSale || (rawSale.id && s.id === rawSale.id)) return false;
        const linkedArr = Array.isArray(s.allLinkedOS) ? s.allLinkedOS : [];
        return linkedArr.some(num => String(num || '').trim().toLowerCase() === oldLower);
      });
      for (const sib of siblings) {
        const updatedLinked = (sib.allLinkedOS || []).map(num =>
          String(num || '').trim().toLowerCase() === oldLower ? newOSNum : num
        );
        await onUpdateRow(sheetName, sib, { ...sib, allLinkedOS: updatedLinked }).catch(() => {});
      }
    }

    // 1. Sincronização segura de duplicatas em CONTAS_RECEBER vinculadas a esta OS
    const receberList = data?.['CONTAS_RECEBER'] || [];
    let effectiveReceber = Array.isArray(receberList) ? [...receberList] : [];
    const applyLocalReceberUpdate = (oldInv, newInv) => {
      effectiveReceber = effectiveReceber.map(r => (r === oldInv || (oldInv?.id && r?.id === oldInv.id)) ? newInv : r);
    };
    const applyLocalReceberDelete = (oldInv) => {
      effectiveReceber = effectiveReceber.filter(r => !(r === oldInv || (oldInv?.id && r?.id === oldInv.id)));
    };
    const applyLocalReceberAdd = (items) => {
      effectiveReceber = [...effectiveReceber, ...items];
    };

    const isRespTitular = (
      finalizedRow.BOLETO_TITULAR_TIPO === 'responsavel' ||
      finalizedRow.boletoTitularTipo === 'responsavel' ||
      finalizedRow.TITULAR_BOLETO === 'Responsável'
    ) && Boolean(
      finalizedRow.BOLETO_PAGADOR_NOME ||
      finalizedRow.boletoPagadorNome ||
      finalizedRow['Responsável Nome'] ||
      finalizedRow['Responsável'] ||
      finalizedRow.RESPONSAVEL_NOME ||
      finalizedRow.RESPONSAVEL
    );

    const titularPagadorName = isRespTitular
      ? (finalizedRow.BOLETO_PAGADOR_NOME || finalizedRow.boletoPagadorNome || finalizedRow['Responsável Nome'] || finalizedRow['Responsável'] || finalizedRow.RESPONSAVEL_NOME || finalizedRow.RESPONSAVEL || 'Responsável')
      : (finalizedRow.CLIENTE || rawSale.CLIENTE || 'Cliente');

    const titularPagadorCpf = isRespTitular
      ? (finalizedRow.BOLETO_PAGADOR_CPF || finalizedRow.boletoPagadorCpf || finalizedRow['Responsável CPF'] || finalizedRow.RESPONSAVEL_CPF || '')
      : (finalizedRow.CPF || rawSale.CPF || '');

    const effectiveRespName = finalizedRow.RESPONSAVEL_CLEARED ? '' : (finalizedRow.RESPONSAVEL_NOME || finalizedRow.RESPONSAVEL || finalizedRow['Responsável Nome'] || finalizedRow['Responsável'] || '');
    const effectiveRespCpf = finalizedRow.RESPONSAVEL_CLEARED ? '' : (finalizedRow.RESPONSAVEL_CPF || finalizedRow['Responsável CPF'] || finalizedRow.responsavelCpf || '');
    const osStoreUnit = finalizedRow.CIDADE || finalizedRow.LOJA || finalizedRow.UNIDADE || finalizedRow.selectedCity || editingOrder.unit || 'Cajati';
    const clientName = finalizedRow.CLIENTE || rawSale.CLIENTE || 'Cliente';
    const osProductDesc = finalizedRow.PRODUTO || finalizedRow.LENTE || rawSale.PRODUTO || 'Óculos Completo';
    const isOrderConfirmed = Boolean(
      finalizedRow.PAGAMENTO_CONFERIDO === 'Sim' ||
      finalizedRow.PAGAMENTO_CONFERIDO === true ||
      finalizedRow.DUPLICATAS_GERADAS === true ||
      editingOrder.isConfirmed
    );

    // Sincroniza número da OS, pagador, titular, valores e parcelas no Contas a Receber
    if (Array.isArray(receberList) && (oldOSNum || newOSNum)) {
      const linkedInvoices = receberList.filter(inv =>
        (oldOSNum && isMatchingOS(inv, oldOSNum.toLowerCase())) ||
        (newOSNum && isMatchingOS(inv, newOSNum.toLowerCase()))
      );

      const paidInvoices = linkedInvoices.filter(inv => inv.STATUS === 'Recebido' || inv.STATUS === 'Pago');
      const pendingInvoices = linkedInvoices.filter(inv => {
        const st = String(inv.STATUS || '').trim().toLowerCase();
        return st !== 'recebido' && st !== 'pago' && st !== 'cancelado' && st !== 'reparcelado' && st !== 'liquidado' && st !== 'substituido';
      });

      // Extrai as novas parcelas estruturadas salvas da edição
      let newParcelas = [];
      try {
        if (Array.isArray(finalizedRow.parcelas) && finalizedRow.parcelas.length > 0) {
          newParcelas = finalizedRow.parcelas;
        } else if (finalizedRow.PARCELAS_JSON) {
          newParcelas = typeof finalizedRow.PARCELAS_JSON === 'string' ? JSON.parse(finalizedRow.PARCELAS_JSON) : finalizedRow.PARCELAS_JSON;
        }
      } catch (e) {
        newParcelas = [];
      }

      // Se houver parcelas novas e já existiam duplicatas (ou a OS já está confirmada — ex: trocou À Vista -> Boleto), sincroniza/gera de forma cirúrgica
      if (newParcelas && newParcelas.length > 0 && (pendingInvoices.length > 0 || linkedInvoices.length > 0 || isOrderConfirmed)) {
        // Filtra quais novas parcelas ainda NÃO foram pagas
        const unpaidNewParcelas = newParcelas.filter(np => {
          const numP = np.numero || 1;
          const totP = np.totalParcelas || newParcelas.length;
          return !paidInvoices.some(paid => {
            const doc = String(paid.DOCUMENTO || '').toLowerCase();
            const desc = String(paid.DESCRICAO || '').toLowerCase();
            return doc.includes(`${numP}/${totP}`) || desc.includes(`parcela ${numP}/${totP}`) || doc.includes(`parcela ${numP}`) || doc.includes(`${numP}ª`);
          });
        });

        // 1. Atualiza as faturas pendentes existentes com os novos valores, vencimentos e descrições
        const limit = Math.min(pendingInvoices.length, unpaidNewParcelas.length);
        for (let i = 0; i < limit; i++) {
          const inv = pendingInvoices[i];
          const np = unpaidNewParcelas[i];
          const numP = np.numero || (i + 1);
          const totP = np.totalParcelas || newParcelas.length;
          const valP = typeof np.valor === 'number' ? formatMoney(np.valor) : String(np.valor || '0,00');
          const isoVenc = toIsoDate(np.vencimento) || inv.DATA_VENCIMENTO || new Date().toISOString().split('T')[0];

          const updatedInv = {
            ...inv,
            OS: newOSNum,
            'OS DA VENDA': newOSNum,
            VENDA_OS: newOSNum,
            osNumero: newOSNum,
            DOCUMENTO: `BOLETO ${numP}/${totP} - OS ${newOSNum}`,
            DESCRICAO: `OS #${newOSNum} - Parcela ${numP}/${totP} (${osProductDesc})`,
            VALOR: valP,
            DATA_VENCIMENTO: isoVenc,
            'DATA VENCIMENTO': isoVenc,
            VENCIMENTO: isoVenc,
            CLIENTE: titularPagadorName,
            'NOME CLIENTE': titularPagadorName,
            NOME: titularPagadorName,
            PAGADOR: titularPagadorName,
            PAGADOR_NOME: titularPagadorName,
            PAGADOR_CPF: titularPagadorCpf,
            CLIENTE_CPF: titularPagadorCpf,
            CPF: titularPagadorCpf,
            PAGADOR_TIPO: isRespTitular ? 'Responsável' : 'Cliente',
            TITULAR_PARCELA: titularPagadorName,
            TITULAR_TIPO: isRespTitular ? 'responsavel' : 'cliente',
            RESPONSAVEL_NOME: effectiveRespName,
            RESPONSAVEL_CPF: effectiveRespCpf,
            'Responsável CPF': effectiveRespCpf,
            responsavelCpf: effectiveRespCpf,
            'Responsável Legal': effectiveRespName,
            PACIENTE: clientName,
            CIDADE: osStoreUnit,
            LOJA: osStoreUnit,
            UNIDADE: osStoreUnit,
            MEIO_PAGAMENTO: 'Boleto'
          };
          applyLocalReceberUpdate(inv, updatedInv);
          if (onUpdateRow) await onUpdateRow('CONTAS_RECEBER', inv, updatedInv).catch(() => {});
        }

        // 2. Se houver mais parcelas novas do que faturas pendentes, adiciona as extras
        if (unpaidNewParcelas.length > pendingInvoices.length) {
          const toAdd = [];
          for (let i = pendingInvoices.length; i < unpaidNewParcelas.length; i++) {
            const np = unpaidNewParcelas[i];
            const numP = np.numero || (i + 1);
            const totP = np.totalParcelas || newParcelas.length;
            const valP = typeof np.valor === 'number' ? formatMoney(np.valor) : String(np.valor || '0,00');
            const isoVenc = toIsoDate(np.vencimento) || new Date().toISOString().split('T')[0];

            toAdd.push({
              CLIENTE_ID: finalizedRow.CLIENTE_ID || rawSale.CLIENTE_ID || '',
              CLIENTE_CPF: titularPagadorCpf,
              CPF: titularPagadorCpf,
              CLIENTE: titularPagadorName,
              'NOME CLIENTE': titularPagadorName,
              NOME: titularPagadorName,
              PAGADOR: titularPagadorName,
              PAGADOR_NOME: titularPagadorName,
              PAGADOR_CPF: titularPagadorCpf,
              PAGADOR_TIPO: isRespTitular ? 'Responsável' : 'Cliente',
              TITULAR_PARCELA: titularPagadorName,
              TITULAR_TIPO: isRespTitular ? 'responsavel' : 'cliente',
              RESPONSAVEL_NOME: effectiveRespName,
              RESPONSAVEL_CPF: effectiveRespCpf,
              'Responsável CPF': effectiveRespCpf,
              responsavelCpf: effectiveRespCpf,
              'Responsável Legal': effectiveRespName,
              PACIENTE: clientName,
              DESCRICAO: `OS #${newOSNum} - Parcela ${numP}/${totP} (${osProductDesc})`,
              VENDA_OS: newOSNum,
              OS: newOSNum,
              DOCUMENTO: `BOLETO ${numP}/${totP} - OS ${newOSNum}`,
              VALOR: valP,
              DATA_VENCIMENTO: isoVenc,
              'DATA VENCIMENTO': isoVenc,
              VENCIMENTO: isoVenc,
              STATUS: 'Pendente',
              CIDADE: osStoreUnit,
              LOJA: osStoreUnit,
              UNIDADE: osStoreUnit,
              MEIO_PAGAMENTO: 'Boleto',
              OBSERVACOES: `Duplicata gerada após edição da OS #${newOSNum}`,
              DATA_CADASTRO: new Date().toLocaleDateString('pt-BR')
            });
          }
          if (toAdd.length > 0) {
            applyLocalReceberAdd(toAdd);
            if (onAddBatch) await onAddBatch('CONTAS_RECEBER', toAdd).catch(() => {});
            else if (onAddRow) {
              for (const item of toAdd) await onAddRow('CONTAS_RECEBER', item).catch(() => {});
            }
          }
        }

        // 3. Se houver menos parcelas novas do que faturas pendentes, remove as pendentes excedentes
        if (pendingInvoices.length > unpaidNewParcelas.length && onDeleteRow) {
          for (let i = unpaidNewParcelas.length; i < pendingInvoices.length; i++) {
            applyLocalReceberDelete(pendingInvoices[i]);
            await onDeleteRow('CONTAS_RECEBER', pendingInvoices[i]).catch(() => {});
          }
        }

        // 4. Sincroniza faturas já pagas com o número da OS renomeado e novos metadados
        if (paidInvoices.length > 0 && onUpdateRow) {
          for (const inv of paidInvoices) {
            try {
              const updatedPaid = {
                ...inv,
                ...(isOSRenamed ? {
                  OS: newOSNum,
                  'OS DA VENDA': newOSNum,
                  VENDA_OS: newOSNum,
                  osNumero: newOSNum,
                  DESCRICAO: String(inv.DESCRICAO || '').replace(new RegExp(oldOSNum, 'gi'), newOSNum),
                  DOCUMENTO: String(inv.DOCUMENTO || '').replace(new RegExp(oldOSNum, 'gi'), newOSNum)
                } : {}),
                CLIENTE: titularPagadorName,
                'NOME CLIENTE': titularPagadorName,
                NOME: titularPagadorName,
                PAGADOR: titularPagadorName,
                PAGADOR_NOME: titularPagadorName,
                PAGADOR_CPF: titularPagadorCpf,
                CLIENTE_CPF: titularPagadorCpf,
                CPF: titularPagadorCpf,
                PAGADOR_TIPO: isRespTitular ? 'Responsável' : 'Cliente',
                TITULAR_PARCELA: titularPagadorName,
                TITULAR_TIPO: isRespTitular ? 'responsavel' : 'cliente',
                RESPONSAVEL_NOME: effectiveRespName,
                RESPONSAVEL_CPF: effectiveRespCpf,
                'Responsável CPF': effectiveRespCpf,
                responsavelCpf: effectiveRespCpf,
                'Responsável Legal': effectiveRespName,
                PACIENTE: clientName,
                CIDADE: osStoreUnit,
                LOJA: osStoreUnit,
                UNIDADE: osStoreUnit
              };
              applyLocalReceberUpdate(inv, updatedPaid);
              await onUpdateRow('CONTAS_RECEBER', inv, updatedPaid).catch(() => {});
            } catch (_) {}
          }
        }
      } else if (parseCurrency(finalizedRow.RESTANTE) <= 0 && pendingInvoices.length > 0 && onDeleteRow) {
        // Se a OS foi quitada integralmente na edição, purga faturas pendentes para não deixar débitos fantasmas
        for (const pend of pendingInvoices) {
          applyLocalReceberDelete(pend);
          await onDeleteRow('CONTAS_RECEBER', pend).catch(() => {});
        }
      } else {
        // Sincronização padrão para todas as faturas vinculadas (inclusive pagas e saldo restante não-Boleto)
        const editedRestVal = parseCurrency(finalizedRow.RESTANTE);
        const editedRestMethod = finalizedRow.FORMA_RESTANTE || finalizedRow.formaPagamentoRestante || '';
        const editedDueIso = toIsoDate(finalizedRow.PREVISAO_ENTREGA || finalizedRow.DATA_ENTREGA || '') || '';
        for (const inv of linkedInvoices) {
          try {
            const isSinglePendingNonBoleto = pendingInvoices.length === 1 && inv === pendingInvoices[0] && editedRestVal > 0 && (!newParcelas || newParcelas.length === 0);
            const updatedInv = {
              ...inv,
              ...(isOSRenamed ? {
                OS: newOSNum,
                'OS DA VENDA': newOSNum,
                VENDA_OS: newOSNum,
                osNumero: newOSNum,
                DESCRICAO: String(inv.DESCRICAO || '').replace(new RegExp(oldOSNum, 'gi'), newOSNum),
                DOCUMENTO: String(inv.DOCUMENTO || '').replace(new RegExp(oldOSNum, 'gi'), newOSNum)
              } : {}),
              ...(isSinglePendingNonBoleto ? {
                VALOR: formatMoney(editedRestVal),
                ...(editedRestMethod ? { MEIO_PAGAMENTO: editedRestMethod } : {}),
                ...(editedDueIso ? { DATA_VENCIMENTO: editedDueIso, 'DATA VENCIMENTO': editedDueIso, VENCIMENTO: editedDueIso } : {})
              } : {}),
              CLIENTE: titularPagadorName,
              'NOME CLIENTE': titularPagadorName,
              NOME: titularPagadorName,
              PAGADOR: titularPagadorName,
              PAGADOR_NOME: titularPagadorName,
              PAGADOR_CPF: titularPagadorCpf,
              CLIENTE_CPF: titularPagadorCpf,
              CPF: titularPagadorCpf,
              PAGADOR_TIPO: isRespTitular ? 'Responsável' : 'Cliente',
              TITULAR_PARCELA: titularPagadorName,
              TITULAR_TIPO: isRespTitular ? 'responsavel' : 'cliente',
              RESPONSAVEL_NOME: effectiveRespName,
              RESPONSAVEL_CPF: effectiveRespCpf,
              'Responsável CPF': effectiveRespCpf,
              responsavelCpf: effectiveRespCpf,
              'Responsável Legal': effectiveRespName,
              PACIENTE: clientName,
              CIDADE: osStoreUnit,
              LOJA: osStoreUnit,
              UNIDADE: osStoreUnit
            };
            applyLocalReceberUpdate(inv, updatedInv);
            if (onUpdateRow) await onUpdateRow('CONTAS_RECEBER', inv, updatedInv);
          } catch (updateErr) {
            console.warn('Aviso ao sincronizar duplicata no Contas a Receber:', updateErr);
          }
        }
      }
    }

    // 2. Sincronização completa no FLUXO_CAIXA (valor, formaPagamento, paymentSplits, loja, data, nº OS, motivo, detalhes e cortesia)
    const fluxoList = data?.['FLUXO_CAIXA'] || [];
    if (Array.isArray(fluxoList) && (onUpdateRow || onAddRow) && (oldOSNum || newOSNum || rawSale.id)) {
      const matchingCash = fluxoList.filter(m =>
        isCashMovementMatchingOS(m, {
          saleId: rawSale.id || finalizedRow.id || '',
          oldOSNum,
          newOSNum
        })
      );
      if (matchingCash.length > 0 && onUpdateRow) {
        const primaryCashMov = matchingCash[0];
        try {
          const syncedPrimary = buildSyncedCashMovementFromSale(
            {
              ...finalizedRow,
              id: finalizedRow.id || rawSale.id || '',
              CLIENTE: clientName || finalizedRow.CLIENTE,
              UNIDADE: osStoreUnit,
              CIDADE: osStoreUnit,
              LOJA: osStoreUnit
            },
            primaryCashMov
          );
          await onUpdateRow('FLUXO_CAIXA', primaryCashMov, syncedPrimary);
        } catch (fcErr) {
          console.warn('Aviso ao sincronizar FLUXO_CAIXA na edição da OS:', fcErr);
        }

        // Remove pernas extras legadas (splits antigos separados) para não duplicar/inflar o Histórico do PDV
        if (matchingCash.length > 1 && onDeleteRow) {
          for (const extraMov of matchingCash.slice(1)) {
            try {
              await onDeleteRow('FLUXO_CAIXA', extraMov);
            } catch (delExtraErr) {
              console.warn('Aviso ao limpar perna duplicada legada no FLUXO_CAIXA:', delExtraErr);
            }
          }
        }
      } else if (matchingCash.length === 0 && onAddRow && !finalizedRow.isSecondaryOS) {
        // Se a OS editada ainda não tinha lançamento no FLUXO_CAIXA mas possui entrada imediata ou cortesia editada, sincroniza
        const candidateMov = buildSyncedCashMovementFromSale({
          ...finalizedRow,
          id: finalizedRow.id || rawSale.id || '',
          CLIENTE: clientName || finalizedRow.CLIENTE,
          UNIDADE: osStoreUnit,
          CIDADE: osStoreUnit,
          LOJA: osStoreUnit
        }, null);
        if (candidateMov && candidateMov.valor > 0) {
          try {
            await onAddRow('FLUXO_CAIXA', candidateMov);
          } catch (addFcErr) {
            console.warn('Aviso ao criar lançamento sincronizado no FLUXO_CAIXA:', addFcErr);
          }
        }
      }
    }

    // 3. Atualizar ficha e saldo devedor do titular em CLIENTES_CADASTRADOS usando effectiveReceber (pós-mutações)
    const isInvoiceOpenDebt = (r) => {
      const st = String(r?.STATUS || '').trim().toLowerCase();
      return st !== 'recebido' && st !== 'pago' && st !== 'cancelado' && st !== 'reparcelado' && st !== 'liquidado' && st !== 'substituido';
    };
    const updatedReceber = effectiveReceber;
    const patientClientRecord = (clientsData || []).find(c => isSameClient(c, finalizedRow)) || editingOrder.clientData;

    if (isRespTitular) {
      // O pagador/devedor legal das parcelas é o Responsável Financeiro
      const respClientRecord = Array.isArray(clientsData) ? clientsData.find(c => {
        const cCpf = String(c['CPF / CNPJ'] || c['CPF'] || '').replace(/\D/g, '');
        const rCpf = String(titularPagadorCpf || '').replace(/\D/g, '');
        if (rCpf.length >= 7 && cCpf === rCpf) return true;
        const cName = String(c['Nome Completo'] || c['NOME'] || '').trim().toLowerCase();
        const rName = String(titularPagadorName || '').trim().toLowerCase();
        return cName && rName && cName === rName;
      }) : null;

      if (respClientRecord && onUpdateRow) {
        const respPendingInvoices = updatedReceber.filter(r => {
          const isMatch = (respClientRecord.id && r.CLIENTE_ID === respClientRecord.id) ||
                          (titularPagadorCpf && (r.CLIENTE_CPF === titularPagadorCpf || r.CPF === titularPagadorCpf)) ||
                          (titularPagadorName && (r.CLIENTE === titularPagadorName || r.NOME === titularPagadorName));
          return isMatch && isInvoiceOpenDebt(r);
        });
        const respDebt = respPendingInvoices.reduce((sum, r) => sum + parseCurrency(r.VALOR), 0);
        const updatedResp = {
          ...respClientRecord,
          'Valor Devido': formatMoney(respDebt),
          'Status de Pagamento': respDebt > 0 ? 'Inadimplente' : 'Em dia'
        };
        await onUpdateRow('CLIENTES_CADASTRADOS', respClientRecord, updatedResp).catch(() => {});
      }

      // Se o paciente for um cliente cadastrado distinto, atualiza sua dívida real e número da OS
      if (patientClientRecord && patientClientRecord !== respClientRecord && onUpdateRow) {
        const patientPendingInvoices = updatedReceber.filter(r => {
          const isMatch = (patientClientRecord.id && r.CLIENTE_ID === patientClientRecord.id) ||
                          (patientClientRecord['CPF / CNPJ'] && r.CPF === patientClientRecord['CPF / CNPJ']) ||
                          (clientName && (r.CLIENTE === clientName || r.PACIENTE === clientName));
          return isMatch && isInvoiceOpenDebt(r) && r.TITULAR_TIPO !== 'responsavel';
        });
        const patientDebt = patientPendingInvoices.reduce((sum, r) => sum + parseCurrency(r.VALOR), 0);
        const updatedPatient = {
          ...patientClientRecord,
          'Valor Devido': formatMoney(patientDebt),
          'Status de Pagamento': patientDebt > 0 ? 'Inadimplente' : 'Em dia',
          ...(isOSRenamed ? {
            numeroOS: newOSNum,
            'OS DA VENDA': newOSNum,
            'OS': newOSNum,
            'VENDA_OS': newOSNum
          } : {})
        };
        await onUpdateRow('CLIENTES_CADASTRADOS', patientClientRecord, updatedPatient).catch(() => {});
      }
    } else {
      // Titular padrão (o próprio cliente)
      if (patientClientRecord && onUpdateRow) {
        const clientPendingInvoices = updatedReceber.filter(r => {
          const isMatch = (patientClientRecord.id && r.CLIENTE_ID === patientClientRecord.id) ||
                          (titularPagadorCpf && (r.CLIENTE_CPF === titularPagadorCpf || r.CPF === titularPagadorCpf)) ||
                          (titularPagadorName && (r.CLIENTE === titularPagadorName || r.NOME === titularPagadorName));
          return isMatch && isInvoiceOpenDebt(r);
        });
        const realDebt = clientPendingInvoices.reduce((sum, r) => sum + parseCurrency(r.VALOR), 0);
        const updatedClient = {
          ...patientClientRecord,
          'Valor Devido': formatMoney(realDebt),
          'Status de Pagamento': realDebt > 0 ? 'Inadimplente' : 'Em dia',
          ...(isOSRenamed ? {
            numeroOS: newOSNum,
            'OS DA VENDA': newOSNum,
            'OS': newOSNum,
            'VENDA_OS': newOSNum
          } : {})
        };
        await onUpdateRow('CLIENTES_CADASTRADOS', patientClientRecord, updatedClient).catch(() => {});
      }
    }

    setEditingOrder(null);
    const osNum = finalizedRow['OS DA VENDA'] || finalizedRow['OS'] || finalizedRow.numeroOS || 'Atualizada';
    if (finalizedRow.COR_SEMAFORO === 'Roxo' || finalizedRow.STATUS_OS === 'Ajustada / Editada') {
      setSuccessToast(`🟣 OS #${osNum} ajustada com sucesso! Semáforo alterado para Roxo para nova conferência da gerência.`);
    } else {
      setSuccessToast(`✅ OS #${osNum} atualizada com sucesso!`);
    }
    setTimeout(() => setSuccessToast(''), 5000);
  };

  const toggleCollapse = (orderId) => {
    setCollapsedOrders(prev => ({
      ...prev,
      [orderId]: !prev[orderId]
    }));
  };

  const expandAll = () => {
    setCollapsedOrders({});
  };

  const collapseAll = (ordersList) => {
    const all = {};
    (ordersList || []).forEach(o => { all[o.id] = true; });
    setCollapsedOrders(all);
  };

  const openLabelModal = (order) => {
    setOsDataForPrint(null);
    setPrintClient(null);
    setOsDataForLabPrint(null);
    setPrintLabClient(null);
    setReceiptPrintData(null);
    setLabelModalData(null);
    setReceiptPrintData(null);

    const clientMatch = clientsData.find(c => isSameClient(c, {
      'Nome Completo': order.clientName,
      'WhatsApp': order.clientPhone,
      'CPF / CNPJ': order.clientCPF
    })) || {};

    const titularLabelName = order.titularClientName || clientMatch?.['Nome Completo'] || order.raw?.['CLIENTE'] || order.clientName || '';
    setLabelModalData({
      ...clientMatch,
      ...order.raw,
      numeroOS: order.osNumber,
      osNumber: order.osNumber,
      clientName: titularLabelName,
      NOME: order.armacao || order.product || order.raw?.['ARMAÇÃO'] || order.raw?.['PRODUTO'] || '',
      pacienteNome: order.pacienteNome || order.raw?.['PACIENTE'] || order.raw?.['NOME_BENEFICIARIO'] || order.raw?.['nomePessoa'] || '',
      PACIENTE: order.pacienteNome || order.raw?.['PACIENTE'] || order.raw?.['NOME_BENEFICIARIO'] || order.raw?.['nomePessoa'] || '',
      armacao: order.armacao,
      lente: order.lente,
      unidade: order.unit,
      dtEntrega: formatDate(order.dtEntrega),
      odEsf: order.odEsf || order.raw?.OD_ESF || order.raw?.odEsf || '',
      odCil: order.odCil || order.raw?.OD_CIL || order.raw?.odCil || '',
      odEixo: order.odEixo || order.raw?.OD_EIXO || order.raw?.odEixo || '',
      odDnp: order.odDnp || order.raw?.OD_DNP || order.raw?.odDnp || '',
      odAlt: order.odAlt || order.raw?.OD_ALT || order.raw?.odAlt || '',
      oeEsf: order.oeEsf || order.raw?.OE_ESF || order.raw?.oeEsf || '',
      oeCil: order.oeCil || order.raw?.OE_CIL || order.raw?.oeCil || '',
      oeEixo: order.oeEixo || order.raw?.OE_EIXO || order.raw?.oeEixo || '',
      oeDnp: order.oeDnp || order.raw?.OE_DNP || order.raw?.oeDnp || '',
      oeAlt: order.oeAlt || order.raw?.OE_ALT || order.raw?.oeAlt || '',
      adicao: order.adicao || order.raw?.ADICAO || order.raw?.adicao || ''
    });
  };

  // Consolidação de todas as Ordens de Serviço (Filtra estritamente parcelas para não aparecerem na gestão de OS)
  const allOrders = useMemo(() => {
    const rawSales = salesData.length > 0
      ? salesData
      : (data["Registro_Vendas"] || data["BD MARKETING"] || data["VENDAS"] || []);
    
    // 1. Filtrar registros que são parcelas individuais ou duplicatas financeiras
    const validSales = rawSales.filter(sale => !isInstallmentRow(sale));

    // 2. Mapeia vendas com número de OS e desduplica linhas repetidas de parcelas
    const seenOSNumbers = new Set();
    const list = [];

    validSales.forEach((sale, idx) => {
      const osNum = sale["OS DA VENDA"] || sale["OS"] || sale["numeroOS"] || sale["osNumber"] || sale["VENDA_OS"] || sale["OS da COMPRA"] || sale["OS da VENDA"] || sale["Nº DA OS"] || sale["Num OS"] || sale["osNumero"] || sale["os"];
      if (!osNum || String(osNum).trim() === "" || String(osNum) === "—") return;

      const osNumber = String(osNum).trim();
      const upperOS = osNumber.toUpperCase();

      // Desduplica com segurança evitando esconder OSs editadas
      const isMultiSuffix = hasOSSubIndex(osNumber);
      const isMultiRow = Boolean(
        sale["isMultiOS"] === true || 
        sale["isSecondaryOS"] === true ||
        (Array.isArray(sale["allLinkedOS"]) && sale["allLinkedOS"].length > 1) ||
        isMultiSuffix
      );
      const saleUniqueKey = sale.id
        ? `id_${sale.id}`
        : (isMultiRow
            ? `os_${upperOS}_${sale.osIndex || idx}`
            : `os_${upperOS}_${String(sale["UNIDADE"] || sale["CIDADE"] || sale["LOJA"] || "").trim().toUpperCase()}`);
      if (seenOSNumbers.has(saleUniqueKey)) {
        return;
      }
      seenOSNumbers.add(saleUniqueKey);

      const rawTitularName = (sale["TITULAR_NOME"] || sale["TITULAR_COMPRA"] || sale["COMPRADOR_NOME"] || sale["CLIENTE"] || sale["NOME CLIENTE"] || sale["NOME"] || sale["Cliente"] || sale["Nome Completo"] || "Cliente").trim();
      const clientName = rawTitularName;
      
      // Localiza cliente no cadastro por ID/CPF único ou nome
      const matchedClient = clientsData.find(c => isSameClient(c, sale));

      // Detecta unidade de forma universal via resolveOSUnit (suporta todos os 14 prefixos e case-insensitive)
      const unit = resolveOSUnit(sale, matchedClient);

      // Status padrão da OS
      let status = sale["STATUS_OS"] || sale["SITUAÇÃO"] || "No Laboratório";
      if (status === "Aguardando Confirmação" || status === "Aguardando Confirmação Financeira" || status === "Aguardando Pagamento" || status === "Aguardando Aprovação") {
        status = "Aguardando Confirmação";
      } else if (status === "Pendente de Correção" || status === "Pendente de Ajuste" || status === "Necessita Ajuste" || status === "Ajuste Necessário") {
        status = "Pendente de Correção";
      } else if (status === "Ajustada / Editada" || status === "OS Ajustada" || status === "Ajustada" || status === "Editada") {
        status = "Ajustada / Editada";
      } else if (status === "Pendente de Entrega" || status === "PENDENTE DE ENTREGA") {
        status = "Pendente de Entrega";
      } else if (status === "Pago" || status === "PAGO" || status === "Entregue" || status === "Concluído") {
        status = "Entregue";
      } else if (status === "Pendente" || status === "PENDENTE" || status === "Aberto") {
        status = "No Laboratório";
      }

      const segundoConfere = Boolean(
        status === "Pendente de Entrega" ||
        sale["SEGUNDO_CONFERE"] === true ||
        sale["SEGUNDA_CONFERENCIA"] === "Sim" ||
        sale["PENDENTE_ENTREGA"] === true ||
        sale["segundoConfere"] === true ||
        sale["pendenteEntrega"] === true
      );
      const dataSegundoConfere = sale["DATA_SEGUNDO_CONFERE"] || sale["dataSegundoConfere"] || "";
      const segundoConferePor = sale["SEGUNDO_CONFERE_POR"] || sale["segundoConferePor"] || "";
      if (segundoConfere && status !== "Entregue" && status !== "Cancelada" && status !== "Aguardando Confirmação" && status !== "Pendente de Correção" && status !== "Ajustada / Editada") {
        status = "Pendente de Entrega";
      }

      const motivoAjuste = sale["MOTIVO_AJUSTE"] || sale["motivoAjuste"] || "";
      let itensAjuste = safeParseJsonArray(sale["ITENS_AJUSTE"]);
      if (itensAjuste.length === 0 && typeof sale["ITENS_AJUSTE"] === "string" && sale["ITENS_AJUSTE"].trim() && !sale["ITENS_AJUSTE"].trim().startsWith("[")) {
        itensAjuste = [sale["ITENS_AJUSTE"].trim()];
      }
      const dataAjuste = sale["DATA_SOLICITACAO_AJUSTE"] || sale["dataAjuste"] || "";
      const ajustadoPor = sale["SOLICITADO_POR_AJUSTE"] || sale["ajustadoPor"] || "";
      
      const isPreConfirmationWorkflow = status === "Aguardando Confirmação" || status === "Pendente de Correção" || status === "Ajustada / Editada";
      const foiAjustada = Boolean(
        ((sale["FOI_AJUSTADA"] || sale["AJUSTE_REALIZADO"] || sale["foiAjustada"]) && isPreConfirmationWorkflow) ||
        status === "Ajustada / Editada" ||
        sale["COR_SEMAFORO"] === "Roxo"
      );
      let corSemaforo = sale["COR_SEMAFORO"] || (
        status === "Pendente de Entrega" ? "Branco" :
        (status === "Ajustada / Editada" ? "Roxo" :
        (status === "Pendente de Correção" ? "Amarelo" :
        (status === "Aguardando Confirmação" ? "Azul" :
        (status === "Entregue" ? "Verde" : "Vermelho"))))
      );
      if (corSemaforo === "Amarelo" && (status === "Aguardando Confirmação" || Boolean(motivoAjuste))) {
        status = "Pendente de Correção";
      } else if (corSemaforo === "Roxo" || (foiAjustada && (status === "Aguardando Confirmação" || status === "Pendente de Correção" || status === "Ajustada / Editada"))) {
        status = "Ajustada / Editada";
        corSemaforo = "Roxo";
      }

      const dtVenda = sale["DATA  DA VENDA"] || sale["DATA DA VENDA"] || sale["DATA_VENDA"] || sale["Data da Venda"] || sale["dataVenda"] || sale["data_venda"] || sale["DATA"] || sale["Data"] || "";
      const extractedDelivery = extractOSDeliveryDates(sale, status);
      const dtEntrega = extractedDelivery.dtEntrega;
      const dtChegada = extractedDelivery.dtChegada;
      const dtRetirada = extractedDelivery.dtRetirada;
      const dtEntregaReal = dtRetirada;
      const quemRetirou = sale["QUEM_RETIROU"] || "";
      const obsEntrega = sale["OBS_ENTREGA"] || "";

      // Verifica atraso (suporta formato brasileiro DD/MM/YYYY e ISO YYYY-MM-DD)
      let isDelayed = false;
      if (dtEntrega && status !== "Entregue" && status !== "Cancelada") {
        const s = String(dtEntrega).trim();
        let dStr = s;
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
          const [d, m, y] = s.split('/');
          dStr = `${y}-${m}-${d}`;
        }
        const deliveryDate = new Date(dStr + "T23:59:59");
        if (!isNaN(deliveryDate.getTime()) && deliveryDate < new Date()) {
          isDelayed = true;
        }
      }

      const clientCPF = matchedClient?.["CPF / CNPJ"] || matchedClient?.["CPF"] || sale["CPF"] || "";
      const formasPagamento = sale["FORMAS_PAGAMENTO"] || sale["FORMA_PAGTO"] || sale["FORMA DE PAGAMENTO"] || sale["MEIO_PAGAMENTO"] || "";
      const resolvedFin = resolveOSFinancials(sale, matchedClient);
      const valorTotal = resolvedFin.totalFmt;
      let valorEntrada = resolvedFin.entradaFmt;
      let restante = resolvedFin.restanteFmt;

      // Resolução do método de pagamento da Entrada e do Restante
      let formaEntrada = sale["FORMA_ENTRADA"] || sale["formaPagamentoEntrada"] || matchedClient?.["FORMA_ENTRADA"] || matchedClient?.["formaPagamentoEntrada"] || "";
      let formaRestante = sale["FORMA_RESTANTE"] || sale["formaPagamentoRestante"] || matchedClient?.["FORMA_RESTANTE"] || matchedClient?.["formaPagamentoRestante"] || "";
      if ((!formaEntrada || !formaRestante) && formasPagamento) {
        const parts = String(formasPagamento).split(/\s*\+\s*|\n/).map(s => s.trim()).filter(Boolean);
        const entParts = [];
        const restParts = [];
        parts.forEach(part => {
          const isRest = /^\[Restante\]/i.test(part) || /restante|falta|boleto|carnê|carne/i.test(part);
          let mName = '';
          if (/boleto|carnê|carne/i.test(part)) mName = 'Boleto';
          else if (/pix/i.test(part)) mName = 'PIX';
          else if (/dinheiro|espécie/i.test(part)) mName = 'Dinheiro';
          else if (/d[eé]bito/i.test(part)) mName = 'Cartão de Débito';
          else if (/cr[eé]dito/i.test(part)) {
            const mParc = part.match(/(\d+)\s*x/i);
            mName = mParc && parseInt(mParc[1], 10) > 1 ? `Cartão de Crédito (${mParc[1]}x)` : 'Cartão de Crédito';
          } else if (/combinar|retirada/i.test(part)) mName = 'A Combinar na Retirada';
          if (mName) {
            if (isRest) {
              if (!restParts.includes(mName)) restParts.push(mName);
            } else {
              if (!entParts.includes(mName)) entParts.push(mName);
            }
          }
        });
        if (!formaEntrada && parseCurrency(valorEntrada) > 0 && entParts.length > 0) {
          formaEntrada = entParts.join(' + ');
        }
        if (!formaRestante && parseCurrency(restante) > 0 && restParts.length > 0) {
          formaRestante = restParts.join(' + ');
        }
      }
      const dioptria = sale["DIOPTRIA"] || "";
      const medico = sale["MEDICO"] || "";

      // Dados de Prescrição Óptica Detalhada (OD e OE) — não vaza receita antiga do cliente para OS nova só de armação ou que já tem receita própria
      const hasOwnSaleRx = Boolean(
        sale["OD_ESF"] || sale["odEsf"] || sale["OE_ESF"] || sale["oeEsf"] ||
        sale["OD_CIL"] || sale["odCil"] || sale["OE_CIL"] || sale["oeCil"] ||
        sale["OD_PERTO_ESF"] || sale["odPertoEsf"] || sale["OE_PERTO_ESF"] || sale["oePertoEsf"] ||
        sale["ADICAO"] || sale["adicao"]
      );
      const hasOnlyFrameSale = Boolean((sale["ARMAÇÃO"] || sale["Armação"]) && !(sale["LENTE"] || sale["Lente"]));
      const allowCliRxFb = !hasOwnSaleRx && !hasOnlyFrameSale;

      const odEsf = sale["OD_ESF"] || sale["odEsf"] || sale["OD ESF"] || (allowCliRxFb ? (matchedClient?.["OD_ESF"] || matchedClient?.["odEsf"] || "") : "");
      const odCil = sale["OD_CIL"] || sale["odCil"] || sale["OD CIL"] || (allowCliRxFb ? (matchedClient?.["OD_CIL"] || matchedClient?.["odCil"] || "") : "");
      const odEixo = sale["OD_EIXO"] || sale["odEixo"] || sale["OD EIXO"] || (allowCliRxFb ? (matchedClient?.["OD_EIXO"] || matchedClient?.["odEixo"] || "") : "");
      const odDnp = sale["OD_DNP"] || sale["odDnp"] || sale["OD DNP"] || (allowCliRxFb ? (matchedClient?.["OD_DNP"] || matchedClient?.["odDnp"] || "") : "");
      const odAlt = sale["OD_ALT"] || sale["odAlt"] || sale["OD ALT"] || (allowCliRxFb ? (matchedClient?.["OD_ALT"] || matchedClient?.["odAlt"] || "") : "");
      const odDp = sale["OD_DP"] || sale["odDp"] || "";
      const odOpa = sale["OD_OPA"] || sale["odOpa"] || "";

      const oeEsf = sale["OE_ESF"] || sale["oeEsf"] || sale["OE ESF"] || (allowCliRxFb ? (matchedClient?.["OE_ESF"] || matchedClient?.["oeEsf"] || "") : "");
      const oeCil = sale["OE_CIL"] || sale["oeCil"] || sale["OE CIL"] || (allowCliRxFb ? (matchedClient?.["OE_CIL"] || matchedClient?.["oeCil"] || "") : "");
      const oeEixo = sale["OE_EIXO"] || sale["oeEixo"] || sale["OE EIXO"] || (allowCliRxFb ? (matchedClient?.["OE_EIXO"] || matchedClient?.["oeEixo"] || "") : "");
      const oeDnp = sale["OE_DNP"] || sale["oeDnp"] || sale["OE DNP"] || (allowCliRxFb ? (matchedClient?.["OE_DNP"] || matchedClient?.["oeDnp"] || "") : "");
      const oeAlt = sale["OE_ALT"] || sale["oeAlt"] || sale["OE ALT"] || (allowCliRxFb ? (matchedClient?.["OE_ALT"] || matchedClient?.["oeAlt"] || "") : "");
      const oeDp = sale["OE_DP"] || sale["oeDp"] || "";
      const oeOpa = sale["OE_OPA"] || sale["oeOpa"] || "";

      const odPertoEsf = sale["OD_PERTO_ESF"] || sale["odPertoEsf"] || "";
      const odPertoCil = sale["OD_PERTO_CIL"] || sale["odPertoCil"] || "";
      const odPertoEixo = sale["OD_PERTO_EIXO"] || sale["odPertoEixo"] || "";
      const odPertoDnp = sale["OD_PERTO_DNP"] || sale["odPertoDnp"] || "";
      const odPertoAlt = sale["OD_PERTO_ALT"] || sale["odPertoAlt"] || "";
      const odPertoDp = sale["OD_PERTO_DP"] || sale["odPertoDp"] || "";
      const odPertoOpa = sale["OD_PERTO_OPA"] || sale["odPertoOpa"] || "";

      const oePertoEsf = sale["OE_PERTO_ESF"] || sale["oePertoEsf"] || "";
      const oePertoCil = sale["OE_PERTO_CIL"] || sale["oePertoCil"] || "";
      const oePertoEixo = sale["OE_PERTO_EIXO"] || sale["oePertoEixo"] || "";
      const oePertoDnp = sale["OE_PERTO_DNP"] || sale["oePertoDnp"] || "";
      const oePertoAlt = sale["OE_PERTO_ALT"] || sale["oePertoAlt"] || "";
      const oePertoDp = sale["OE_PERTO_DP"] || sale["oePertoDp"] || "";
      const oePertoOpa = sale["OE_PERTO_OPA"] || sale["oePertoOpa"] || "";

      const adicao = sale["ADICAO"] || sale["adicao"] || sale["ADIÇÃO"] || (allowCliRxFb ? (matchedClient?.["ADICAO"] || matchedClient?.["adicao"] || "") : "");
      const observacoes = sale["OBSERVACOES"] || sale["OBS"] || sale["Observações"] || sale["observacoes"] || "";
      const fotoReceita = sale["RECEITA_FOTO"] || sale["FOTO_RECEITA"] || sale["Foto da Receita"] || sale["fotoReceita"] || (allowCliRxFb ? (matchedClient?.["Foto da Receita"] || matchedClient?.["RECEITA_FOTO"] || "") : "");
      const laboratorio = sale["LABORATORIO"] || sale["Laboratório"] || sale["LAB"] || "";
      const deadlineInfo = getDeadlineInfo(dtEntrega, status);

      // Metadados de Venda com Múltiplas OS vinculadas (Cobrança Única)
      const saleId = sale["saleId"] || sale["parentSaleId"] || sale.id || "";
      const isMultiOS = Boolean(
        sale["isMultiOS"] === true || 
        (Array.isArray(sale["allLinkedOS"]) && sale["allLinkedOS"].length > 1) ||
        (sale["multiOSCount"] && Number(sale["multiOSCount"]) > 1) ||
        (sale["totalOS"] && Number(sale["totalOS"]) > 1) ||
        /-\d+$/.test(osNumber)
      );
      const isPrimaryOSByNum = Number(sale["osIndex"]) === 1 || /-1$/.test(osNumber);
      const isCortesiaSaleRow = Boolean(
        sale["isCortesia"] || sale["CORTESIA"] ||
        String(sale["FORMAS_PAGAMENTO"] || sale["FORMA_PAGTO"] || "").toLowerCase().includes("cortesia")
      );
      const isSecondaryOS = !isPrimaryOSByNum && Boolean(
        sale["isSecondaryOS"] === true || 
        (!isCortesiaSaleRow && sale["FINANCEIRO_UNIFICADO"] === true && (sale["VALOR TOTAL"] === '0,00' || parseCurrency(sale["VALOR TOTAL"]) === 0))
      );
      const parentSaleId = sale["parentSaleId"] || (isSecondaryOS ? saleId : "");
      
      let osIndex = Number(sale["osIndex"]);
      if (isNaN(osIndex) || !osIndex) {
        const match = osNumber.match(/-(\d+)$/);
        osIndex = match ? Number(match[1]) : 1;
      }

      let totalOS = Number(sale["totalOS"] || sale["multiOSCount"]);
      if (isNaN(totalOS) || !totalOS) {
        if (Array.isArray(sale["allLinkedOS"]) && sale["allLinkedOS"].length > 0) {
          totalOS = sale["allLinkedOS"].length;
        } else if (isMultiOS) {
          totalOS = 2;
        } else {
          totalOS = 1;
        }
      }

      const osLabel = sale["osLabel"] || (isMultiOS ? `Óculos ${osIndex}` : "");
      const allLinkedOS = Array.isArray(sale["allLinkedOS"]) ? sale["allLinkedOS"] : [osNumber];
      const financeiroUnificado = Boolean(
        sale["FINANCEIRO_UNIFICADO"] === true || 
        sale["COBRANCA_UNICA"] === true ||
        isSecondaryOS
      );

      const rawPacienteRaw = String(sale["PACIENTE"] || sale["NOME_BENEFICIARIO"] || sale["CLIENTE_BENEFICIARIO"] || sale["nomePessoa"] || sale["beneficiario"] || "").trim();
      const pacienteNome = /^benefici[aá]rio\s+[oó]culos/i.test(rawPacienteRaw) ? "" : rawPacienteRaw;
      const isAdditionalOS = Boolean(
        isSecondaryOS ||
        (osIndex > 1) ||
        (isMultiSuffix && !/-1$/.test(osNumber))
      );

      const safeTitularName = /^benefici[aá]rio\s+[oó]culos/i.test(String(rawTitularName || "").trim())
        ? (sale["TITULAR_NOME"] || sale["TITULAR_COMPRA"] || sale["COMPRADOR_NOME"] || matchedClient?.["Nome Completo"] || matchedClient?.["NOME"] || "Cliente")
        : rawTitularName;

      // 🛡️ Se tiver paciente especificada (diferente do titular), adota a paciente como cliente principal da OS na Gestão
      const hasSpecificPatient = Boolean(
        pacienteNome && 
        pacienteNome !== '---' && 
        !/^benefici[aá]rio\s+[oó]culos/i.test(pacienteNome) &&
        pacienteNome.trim().toLowerCase() !== String(safeTitularName || "").trim().toLowerCase()
      );
      const effectiveClientName = hasSpecificPatient ? pacienteNome : safeTitularName;
      const titularClientName = safeTitularName;

      list.push({
        raw: sale,
        id: sale.id || ("os-" + idx),
        saleId,
        isMultiOS,
        isSecondaryOS,
        parentSaleId,
        osIndex,
        totalOS,
        osLabel,
        allLinkedOS,
        financeiroUnificado,
        osNumber,
        clientName: effectiveClientName,
        titularClientName,
        pacienteNome,
        isPatientDisplay: Boolean(hasSpecificPatient),
        clientPhone: matchedClient?.["WhatsApp"] || sale["TELEFONE CLIENTE"] || sale["TELEFONE"] || "",
        clientCPF,
        clientCity: matchedClient?.["Cidade"] || unit,
        unit,
        product: sale["PRODUTO"] || [sale["ARMAÇÃO"], sale["LENTE"]].filter(Boolean).join(" + ") || "Óculos Completo",
        lente: sale["LENTE"] || (!(sale["ARMAÇÃO"] || sale["PRODUTO"]) ? (matchedClient?.["Marca de Lente"] || "") : ""),
        armacao: sale["ARMAÇÃO"] || (!(sale["LENTE"] || sale["PRODUTO"]) ? (matchedClient?.["Modelo de Armação"] || "") : ""),
        valorTotal,
        valorEntrada,
        restante,
        formaEntrada,
        formaRestante,
        dioptria,
        medico,
        formasPagamento: cleanBoletoDisplay(formasPagamento),
        formasPagamentoLimpa: cleanPaymentMethodForOS(formasPagamento),
        dtVenda,
        dtEntrega,
        dtChegada,
        dtRetirada,
        dtEntregaReal,
        quemRetirou,
        obsEntrega,
        status,
        isDelayed,
        odEsf,
        odCil,
        odEixo,
        odDnp,
        odAlt,
        odDp,
        odOpa,
        oeEsf,
        oeCil,
        oeEixo,
        oeDnp,
        oeAlt,
        oeDp,
        oeOpa,
        odPertoEsf,
        odPertoCil,
        odPertoEixo,
        odPertoDnp,
        odPertoAlt,
        odPertoDp,
        odPertoOpa,
        oePertoEsf,
        oePertoCil,
        oePertoEixo,
        oePertoDnp,
        oePertoAlt,
        oePertoDp,
        oePertoOpa,
        adicao,
        observacoes,
        fotoReceita,
        laboratorio,
        deadlineInfo,
        clientData: matchedClient,
        matchedClient: matchedClient,
        parcelasJson: sale["PARCELAS_JSON"],
        duplicatasGeradas: sale["DUPLICATAS_GERADAS"] === true,
        pagamentoConferido: sale["PAGAMENTO_CONFERIDO"] === true || sale["PAGAMENTO_CONFERIDO"] === "Sim",
        segundoConfere,
        pendenteEntrega: Boolean(segundoConfere && status !== "Entregue" && status !== "Cancelada"),
        dataSegundoConfere,
        segundoConferePor,
        motivoAjuste,
        itensAjuste,
        dataAjuste,
        ajustadoPor,
        corSemaforo,
        foiAjustada,
        dataAjusteRealizado: sale["DATA_AJUSTE_REALIZADO"] || sale["dataAjusteRealizado"] || sale["DATA_EDICAO"] || "",
        ajustadoPorUsuario: sale["AJUSTADO_POR_USUARIO"] || sale["EDITADO_POR"] || sale["ajustadoPorUsuario"] || "",
        motivoAjusteAnterior: sale["MOTIVO_AJUSTE_ANTERIOR"] || sale["motivoAjusteAnterior"] || "",
        isConfirmed: Boolean(
          sale["PAGAMENTO_CONFERIDO"] === true || 
          sale["PAGAMENTO_CONFERIDO"] === "Sim" || 
          sale["DUPLICATAS_GERADAS"] === true ||
          (status !== "Aguardando Confirmação" && status !== "Pendente de Correção" && status !== "Ajustada / Editada")
        ),
        isPending: Boolean(
          status === "Aguardando Confirmação" || 
          status === "Ajustada / Editada" ||
          (sale["PAGAMENTO_CONFERIDO"] !== true && sale["PAGAMENTO_CONFERIDO"] !== "Sim" && status !== "Entregue" && status !== "Cancelada" && status !== "No Laboratório")
        ),
        isAdjustmentPending: Boolean(
          (status === "Pendente de Correção" || (Boolean(motivoAjuste) && status !== "Em Produção" && status !== "Pronto para Retirada" && status !== "Pendente de Entrega" && status !== "Entregue" && status !== "Cancelada")) &&
          status !== "Ajustada / Editada" &&
          corSemaforo !== "Roxo"
        ),
        isAdjustmentDone: Boolean(
          status === "Ajustada / Editada" || 
          corSemaforo === "Roxo" || 
          foiAjustada
        ),
        voucher: sale["VOUCHER"] || sale["voucher"] || sale.raw?.["VOUCHER"] || "",
        descontoVoucher: sale["DESCONTO_VOUCHER"] || sale["descontoVoucher"] || sale.raw?.["DESCONTO_VOUCHER"] || "",
        subtotal: sale["SUBTOTAL"] ?? sale["subtotal"] ?? sale.raw?.["SUBTOTAL"] ?? 0,
        desconto: sale["DESCONTO"] ?? sale["desconto"] ?? sale.raw?.["DESCONTO"] ?? 0,
        descontoPercentual: sale["DESCONTO_PERCENTUAL"] ?? sale["descontoPercentual"] ?? sale.raw?.["DESCONTO_PERCENTUAL"] ?? 0,
        TIPO_DESCONTO: sale["TIPO_DESCONTO"] || sale["tipo_desconto"] || sale.raw?.["TIPO_DESCONTO"] || "",
        isCortesia: Boolean(sale["isCortesia"] || sale["CORTESIA"] || sale.raw?.["isCortesia"] || sale.raw?.["CORTESIA"] || String(sale["FORMAS_PAGAMENTO"] || sale["FORMA_PAGTO"] || "").toLowerCase().includes("cortesia")),
        CORTESIA: Boolean(sale["isCortesia"] || sale["CORTESIA"] || sale.raw?.["isCortesia"] || sale.raw?.["CORTESIA"] || String(sale["FORMAS_PAGAMENTO"] || sale["FORMA_PAGTO"] || "").toLowerCase().includes("cortesia")),
        itens: Array.isArray(sale["itens"]) ? sale["itens"] : (Array.isArray(sale["ITENS"]) ? sale["ITENS"] : safeParseJsonArray(sale["ITENS_JSON"])),
        detalhes: sale["DETALHES"] || sale["detalhes"] || sale["DETALHE"] || sale["DETALHE DO PRODUTO"] || sale["DETALHES DO PRODUTO"] || sale["DETALHES_PRODUTO"] || sale["OBS_PRODUTO"] || "",
        cor: sale["COR"] || sale["Cor"] || "",
        tratamento: sale["TRATAMENTO"] || sale["Tratamento"] || "",
        material: sale["MATERIAL"] || sale["Material"] || "",
        referenciaSku: sale["REFERENCIA_SKU"] || sale["referenciaSku"] || sale["CODIGO"] || "",
        valorArmacao: sale["VALOR ARMAÇÃO"] || sale["VALOR_ARMACAO"] || sale["valorArmacao"] || "",
        valorLente: sale["VALOR LENTE"] || sale["VALOR_LENTE"] || sale["valorLente"] || "",
        boletoTitularTipo: sale["BOLETO_TITULAR_TIPO"] || sale["boletoTitularTipo"] || sale["TITULAR_BOLETO"] || "",
        boletoPagadorNome: sale["BOLETO_PAGADOR_NOME"] || sale["boletoPagadorNome"] || sale["PAGADOR_BOLETO"] || "",
        boletoPagadorCpf: sale["BOLETO_PAGADOR_CPF"] || sale["boletoPagadorCpf"] || "",
        titularBoleto: sale["TITULAR_BOLETO"] || sale["titularBoleto"] || "",
        responsavelNome: resolveDistinctResponsible(sale, matchedClient).respName,
        responsavelCpf: resolveDistinctResponsible(sale, matchedClient).respCpf,
        ponteAro: sale["PONTE_ARO"] || sale["ponteAro"] || "",
        diagonalMaior: sale["DIAGONAL_MAIOR"] || sale["diagonalMaior"] || "",
        alturaVertical: sale["ALTURA_VERTICAL"] || sale["alturaVertical"] || "",
        ponte: sale["PONTE"] || sale["ponte"] || "",
        aro: sale["ARO"] || sale["aro"] || "",
        instagram: sale["Instagram"] || sale["instagram"] || sale["INSTAGRAM"] || matchedClient?.["Instagram"] || matchedClient?.["instagram"] || matchedClient?.["INSTAGRAM"] || "",
        facebook: sale["Facebook"] || sale["facebook"] || sale["FACEBOOK"] || matchedClient?.["Facebook"] || matchedClient?.["facebook"] || matchedClient?.["FACEBOOK"] || "",
        tiktok: sale["TikTok"] || sale["tiktok"] || sale["TIKTOK"] || matchedClient?.["TikTok"] || matchedClient?.["tiktok"] || matchedClient?.["TIKTOK"] || "",
        responsavelInstagram: sale["Responsável Instagram"] || sale["responsavelInstagram"] || sale["RESPONSAVEL_INSTAGRAM"] || matchedClient?.["Responsável Instagram"] || matchedClient?.["RESPONSAVEL_INSTAGRAM"] || "",
        responsavelFacebook: sale["Responsável Facebook"] || sale["responsavelFacebook"] || sale["RESPONSAVEL_FACEBOOK"] || matchedClient?.["Responsável Facebook"] || matchedClient?.["RESPONSAVEL_FACEBOOK"] || "",
        responsavelTiktok: sale["Responsável TikTok"] || sale["responsavelTiktok"] || sale["RESPONSAVEL_TIKTOK"] || matchedClient?.["Responsável TikTok"] || matchedClient?.["RESPONSAVEL_TIKTOK"] || ""
      });
    });

    // Ordena da mais recente para a mais antiga
    return list.reverse();
  }, [salesData, data, clientsData]);

  // Filtro de Ordens de Serviço (usa data LOCAL do Brasil para evitar bug UTC após 21h BRT)
  const filteredOrders = useMemo(() => {
    const todayIso = getLocalIsoDate();

    // Intervalo de datas do filtro de período
    let minIso = '';
    let maxIso = '';

    if (dateFilterPreset === 'TODAY') {
      minIso = todayIso;
      maxIso = todayIso;
    } else if (dateFilterPreset === 'WEEK') {
      const d = new Date();
      d.setDate(d.getDate() - 7);
      minIso = getLocalIsoDate(d);
      maxIso = todayIso;
    } else if (dateFilterPreset === 'MONTH') {
      const [y, m] = todayIso.split('-');
      minIso = `${y}-${m}-01`;
      const lastDay = new Date(Number(y), Number(m), 0).getDate();
      maxIso = `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
    } else if (dateFilterPreset === 'LAST_MONTH') {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - 1);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const lastDay = new Date(y, d.getMonth() + 1, 0).getDate();
      minIso = `${y}-${m}-01`;
      maxIso = `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
    } else if (dateFilterPreset === 'CUSTOM') {
      minIso = dateFilterStart || '';
      maxIso = dateFilterEnd || '';
    }

    return allOrders.filter(order => {
      // Filtro de Loja
      if (selectedUnit !== "ALL" && order.unit !== selectedUnit) return false;

      // Filtro de Confirmação (Todas / Confirmadas / Pendentes / Com Ajuste / Ajustadas)
      if (confirmationFilter === 'CONFIRMED') {
        if (!order.isConfirmed) return false;
      } else if (confirmationFilter === 'PENDING') {
        if (!order.isPending) return false;
      } else if (confirmationFilter === 'ADJUSTMENT') {
        if (!order.isAdjustmentPending) return false;
      } else if (confirmationFilter === 'ADJUSTED') {
        if (!order.isAdjustmentDone && order.status !== "Ajustada / Editada" && order.corSemaforo !== "Roxo") return false;
      }

      // Filtro de Intervalo de Datas
      if (minIso || maxIso) {
        const rawTargetDate =
          dateFilterField === 'dtEntrega' ? order.dtEntrega :
          dateFilterField === 'dtChegada' ? order.dtChegada :
          dateFilterField === 'dtRetirada' ? order.dtRetirada :
          order.dtVenda;
        const targetIso = rawTargetDate ? toIsoDate(rawTargetDate) : '';
        if (targetIso) {
          if (minIso && targetIso < minIso) return false;
          if (maxIso && targetIso > maxIso) return false;
        } else if (minIso || maxIso) {
          return false;
        }
      }

      // Filtro de Status
      if (selectedStatusFilter === "DELAYED") {
        if (!order.isDelayed) return false;
      } else if (selectedStatusFilter === "Pendente de Correção") {
        if (!order.isAdjustmentPending && order.status !== "Pendente de Correção") return false;
      } else if (selectedStatusFilter === "Ajustada / Editada") {
        if (!order.isAdjustmentDone && order.status !== "Ajustada / Editada" && order.corSemaforo !== "Roxo") return false;
      } else if (selectedStatusFilter === "Pendente de Entrega") {
        if (!isOSPendingDelivery(order)) return false;
      } else if (selectedStatusFilter !== "ALL" && order.status !== selectedStatusFilter) {
        return false;
      }

      // Busca por Texto Aprimorada (Resiliente a Acentos, Pontuação de OS, Tokens e Fallback CPF/Telefone)
      if (search.trim() && !matchesSearchQuery(order, search)) {
        return false;
      }

      return true;
    });
  }, [allOrders, selectedUnit, selectedStatusFilter, search, confirmationFilter, dateFilterPreset, dateFilterStart, dateFilterEnd, dateFilterField]);

  const hiddenMatchesCount = useMemo(() => {
    if (!search.trim() || filteredOrders.length > 0) return 0;
    return allOrders.filter(o => matchesSearchQuery(o, search)).length;
  }, [allOrders, filteredOrders.length, search]);

  // Contadores para cards resumo (dinâmicos conforme a loja selecionada)
  const stats = useMemo(() => {
    return computeOSStats(allOrders, selectedUnit);
  }, [allOrders, selectedUnit]);

  // Confirmar Pagamento da OS, Gerar Duplicatas no Financeiro (CONTAS_RECEBER) e Liberar Montagem
  const handleConfirmApproval = async (order) => {
    if (!order || isApproving || isVendedor) return;
    setIsApproving(true);

    try {
      const todayStr = new Date().toLocaleDateString('pt-BR');
      const todayIso = new Date().toISOString().split('T')[0];
      const restVal = parseCurrency(order.restante);

      // 1. Extrair parcelas estruturadas ou reconstruir do Boleto
      const parcelas = extractOrderInstallments(order);

      // 2. Limpeza preventiva de quaisquer duplicatas pendentes pré-existentes desta OS (evita duplicidades após edição)
      const clientId = order.clientData?.id || order.raw?.CLIENTE_ID || '';
      const clientCpf = order.clientCPF || order.raw?.CLIENTE_CPF || '';
      const clientName = order.titularClientName || order.raw?.TITULAR_NOME || order.raw?.CLIENTE || order.clientName || 'Cliente';

      const isRespTitular = (
        order.boletoTitularTipo === 'responsavel' ||
        order.raw?.BOLETO_TITULAR_TIPO === 'responsavel' ||
        order.raw?.boletoTitularTipo === 'responsavel' ||
        order.raw?.TITULAR_BOLETO === 'Responsável'
      ) && Boolean(
        order.boletoPagadorNome ||
        order.raw?.BOLETO_PAGADOR_NOME ||
        order.raw?.boletoPagadorNome ||
        order.responsavelNome ||
        order.clientData?.['Responsável Nome'] ||
        order.clientData?.['Responsável']
      );

      const titularPagadorName = isRespTitular
        ? (order.boletoPagadorNome || order.raw?.BOLETO_PAGADOR_NOME || order.raw?.boletoPagadorNome || order.responsavelNome || order.clientData?.['Responsável Nome'] || order.clientData?.['Responsável'] || 'Responsável')
        : clientName;

      const titularPagadorCpf = isRespTitular
        ? (order.boletoPagadorCpf || order.raw?.BOLETO_PAGADOR_CPF || order.raw?.boletoPagadorCpf || order.responsavelCpf || order.clientData?.['Responsável CPF'] || '')
        : clientCpf;

      let targetClientId = clientId;
      if (isRespTitular) {
        const respClientInDB = Array.isArray(clientsData) ? clientsData.find(c => {
          const cCpf = String(c['CPF / CNPJ'] || c['CPF'] || '').replace(/\D/g, '');
          const rCpf = String(titularPagadorCpf || '').replace(/\D/g, '');
          if (rCpf.length >= 7 && cCpf === rCpf) return true;
          const cName = String(c['Nome Completo'] || c['NOME'] || '').trim().toLowerCase();
          const rName = String(titularPagadorName || '').trim().toLowerCase();
          return cName && rName && cName === rName;
        }) : null;
        targetClientId = respClientInDB ? (respClientInDB.id || respClientInDB._id || '') : '';
      }

      const existingReceber = data?.['CONTAS_RECEBER'] || [];
      const targetOs = String(order.osNumber).trim().toLowerCase();

      const stalePending = existingReceber.filter(r => {
        return isMatchingOS(r, targetOs) && r.STATUS !== 'Recebido' && r.STATUS !== 'Pago';
      });

      if (onDeleteRow && stalePending.length > 0) {
        for (const stale of stalePending) {
          await onDeleteRow('CONTAS_RECEBER', stale);
        }
      }

      const remainingReceber = existingReceber.filter(r => !stalePending.includes(r));
      
      // Checar se já existem duplicatas pendentes ativas (evita geração duplicada se clicado múltiplas vezes)
      const alreadyHasPendingDuplicatas = remainingReceber.some(r => {
        return isMatchingOS(r, targetOs) && r.STATUS !== 'Recebido' && r.STATUS !== 'Pago';
      });

      // Identificar parcelas que já foram recebidas/pagas anteriormente para não duplicá-las
      const paidInvoices = remainingReceber.filter(r => {
        return isMatchingOS(r, targetOs) && (r.STATUS === 'Recebido' || r.STATUS === 'Pago');
      });

      let newlyCreatedPendingSum = 0;

      const itemsToCreate = [];

      const isSecondaryUnified = Boolean(
        order.isSecondaryOS || 
        order.raw?.isSecondaryOS || 
        (order.financeiroUnificado && parseCurrency(order.valorTotal) === 0)
      );

      if ((onAddBatch || onAddRow) && !alreadyHasPendingDuplicatas && !isSecondaryUnified) {
        if (parcelas && parcelas.length > 0) {
          // GERA EXCLUSIVAMENTE AS PARCELAS DO BOLETO QUE AINDA NÃO FORAM PAGAS
          for (const p of parcelas) {
            const numP = p.numero || 1;
            const totP = p.totalParcelas || parcelas.length;
            // Verificar se esta parcela específica já foi paga anteriormente
            const isAlreadyPaid = paidInvoices.some(paid => {
              const doc = String(paid.DOCUMENTO || '').toLowerCase();
              const desc = String(paid.DESCRICAO || '').toLowerCase();
              return doc.includes(`${numP}/${totP}`) || desc.includes(`parcela ${numP}/${totP}`) || doc.includes(`parcela ${numP}`) || doc.includes(`${numP}ª`);
            });

            if (!isAlreadyPaid) {
              const valP = typeof p.valor === 'number' ? formatMoney(p.valor) : String(p.valor || '0,00');
              const isoVenc = toIsoDate(p.vencimento) || todayIso;
              newlyCreatedPendingSum += parseCurrency(valP);
              itemsToCreate.push({
                CLIENTE_ID: targetClientId,
                CLIENTE_CPF: titularPagadorCpf || clientCpf,
                CPF: titularPagadorCpf || clientCpf,
                CLIENTE: titularPagadorName,
                'NOME CLIENTE': titularPagadorName,
                NOME: titularPagadorName,
                PAGADOR: titularPagadorName,
                PAGADOR_NOME: titularPagadorName,
                PAGADOR_CPF: titularPagadorCpf || clientCpf,
                PAGADOR_TIPO: isRespTitular ? 'Responsável' : 'Cliente',
                TITULAR_PARCELA: titularPagadorName,
                TITULAR_TIPO: isRespTitular ? 'responsavel' : 'cliente',
                RESPONSAVEL_NOME: order.responsavelNome || order.clientData?.['Responsável Nome'] || order.clientData?.['Responsável'] || '',
                RESPONSAVEL_CPF: order.responsavelCpf || order.raw?.['RESPONSAVEL_CPF'] || order.clientData?.['Responsável CPF'] || order.clientData?.['RESPONSAVEL_CPF'] || order.clientData?.['responsavelCpf'] || '',
                'Responsável CPF': order.responsavelCpf || order.raw?.['RESPONSAVEL_CPF'] || order.clientData?.['Responsável CPF'] || order.clientData?.['RESPONSAVEL_CPF'] || order.clientData?.['responsavelCpf'] || '',
                responsavelCpf: order.responsavelCpf || order.raw?.['RESPONSAVEL_CPF'] || order.clientData?.['Responsável CPF'] || order.clientData?.['RESPONSAVEL_CPF'] || order.clientData?.['responsavelCpf'] || '',
                'Responsável Legal': order.responsavelNome || order.clientData?.['Responsável Legal'] || order.clientData?.['Responsável Nome'] || '',
                PACIENTE: clientName,
                DESCRICAO: `OS #${order.osNumber} - Parcela ${numP}/${totP} (${order.product || 'Óculos Completo'})`,
                VENDA_OS: order.osNumber,
                OS: order.osNumber,
                DOCUMENTO: `BOLETO ${numP}/${totP} - OS ${order.osNumber}`,
                VALOR: valP,
                DATA_VENCIMENTO: isoVenc,
                'DATA VENCIMENTO': isoVenc,
                VENCIMENTO: isoVenc,
                STATUS: 'Pendente',
                CIDADE: order.unit,
                LOJA: order.unit,
                UNIDADE: order.unit,
                MEIO_PAGAMENTO: 'Boleto',
                OBSERVACOES: `Duplicata gerada após aprovação financeira da OS #${order.osNumber}${isRespTitular ? ` (Titular: Responsável ${titularPagadorName})` : ''}`,
                DATA_CADASTRO: todayStr
              });
            }
          }
        } else if (restVal > 0) {
          // GERA LANÇAMENTO ÚNICO APENAS SE NÃO FOR PARCELAMENTO
          const paidTotal = paidInvoices.reduce((sum, inv) => sum + parseCurrency(inv.VALOR), 0);
          const effectiveRest = Math.max(0, restVal - paidTotal);
          if (effectiveRest > 0) {
            newlyCreatedPendingSum = effectiveRest;
            const isoVenc = toIsoDate(order.dtEntrega) || todayIso;
            const resolvedMeioRestante = order.formaRestante
              ? (/boleto|carnê|carne/i.test(order.formaRestante) ? 'Boleto' : order.formaRestante)
              : (/boleto|carnê|carne/i.test(order.formasPagamento || '') ? 'Boleto' : 'A Prazo');
            itemsToCreate.push({
              CLIENTE_ID: targetClientId,
              CLIENTE_CPF: titularPagadorCpf || clientCpf,
              CPF: titularPagadorCpf || clientCpf,
              CLIENTE: titularPagadorName,
              'NOME CLIENTE': titularPagadorName,
              NOME: titularPagadorName,
              PAGADOR: titularPagadorName,
              PAGADOR_NOME: titularPagadorName,
              PAGADOR_CPF: titularPagadorCpf || clientCpf,
              PAGADOR_TIPO: isRespTitular ? 'Responsável' : 'Cliente',
              TITULAR_PARCELA: titularPagadorName,
              TITULAR_TIPO: isRespTitular ? 'responsavel' : 'cliente',
              RESPONSAVEL_NOME: order.responsavelNome || order.clientData?.['Responsável Nome'] || order.clientData?.['Responsável'] || '',
              RESPONSAVEL_CPF: order.responsavelCpf || order.raw?.['RESPONSAVEL_CPF'] || order.clientData?.['Responsável CPF'] || order.clientData?.['RESPONSAVEL_CPF'] || order.clientData?.['responsavelCpf'] || '',
              'Responsável CPF': order.responsavelCpf || order.raw?.['RESPONSAVEL_CPF'] || order.clientData?.['Responsável CPF'] || order.clientData?.['RESPONSAVEL_CPF'] || order.clientData?.['responsavelCpf'] || '',
              responsavelCpf: order.responsavelCpf || order.raw?.['RESPONSAVEL_CPF'] || order.clientData?.['Responsável CPF'] || order.clientData?.['RESPONSAVEL_CPF'] || order.clientData?.['responsavelCpf'] || '',
              'Responsável Legal': order.responsavelNome || order.clientData?.['Responsável Legal'] || order.clientData?.['Responsável Nome'] || '',
              PACIENTE: clientName,
              DESCRICAO: `Venda OS #${order.osNumber} - ${order.product || 'Óculos Completo'}${order.formaRestante ? ` (${order.formaRestante})` : ''}`,
              VENDA_OS: order.osNumber,
              OS: order.osNumber,
              DOCUMENTO: `OS #${order.osNumber} - Saldo a Receber`,
              VALOR: formatMoney(effectiveRest),
              DATA_VENCIMENTO: isoVenc,
              'DATA VENCIMENTO': isoVenc,
              VENCIMENTO: isoVenc,
              STATUS: 'Pendente',
              CIDADE: order.unit,
              LOJA: order.unit,
              UNIDADE: order.unit,
              MEIO_PAGAMENTO: resolvedMeioRestante,
              OBSERVACOES: `Duplicata gerada após aprovação financeira da OS #${order.osNumber}. Total: R$ ${order.valorTotal}, Sinal: R$ ${order.valorEntrada}${order.formaRestante ? `, Forma Restante: ${order.formaRestante}` : ''}${isRespTitular ? ` (Titular: Responsável ${titularPagadorName})` : ''}`,
              DATA_CADASTRO: todayStr
            });
          }
        }

        if (itemsToCreate.length > 0) {
          if (onAddBatch) {
            await onAddBatch('CONTAS_RECEBER', itemsToCreate);
          } else if (onAddRow) {
            for (const item of itemsToCreate) {
              await onAddRow('CONTAS_RECEBER', item);
            }
          }
        }
      }

      // 3. Atualizar débito na ficha do titular em CLIENTES_CADASTRADOS
      const matchedClient = clientsData.find(c => isSameClient(c, order.raw || {})) || order.clientData || order.matchedClient;
      const targetDebtClient = isRespTitular
        ? (Array.isArray(clientsData) ? clientsData.find(c => {
            const cCpf = String(c['CPF / CNPJ'] || c['CPF'] || '').replace(/\D/g, '');
            const rCpf = String(titularPagadorCpf || '').replace(/\D/g, '');
            if (rCpf.length >= 7 && cCpf === rCpf) return true;
            const cName = String(c['Nome Completo'] || c['NOME'] || '').trim().toLowerCase();
            const rName = String(titularPagadorName || '').trim().toLowerCase();
            return cName && rName && cName === rName;
          }) : null)
        : matchedClient;

      if (targetDebtClient && onUpdateRow && !order.raw?.DUPLICATAS_GERADAS && !isSecondaryUnified) {
        const curDebt = parseCurrency(targetDebtClient['Valor Devido']);
        const amountToAdd = newlyCreatedPendingSum > 0 ? newlyCreatedPendingSum : restVal;
        if (amountToAdd > 0) {
          const newDebt = (curDebt + amountToAdd).toFixed(2).replace('.', ',');
          await onUpdateRow('CLIENTES_CADASTRADOS', targetDebtClient, {
            ...targetDebtClient,
            'Valor Devido': newDebt,
            'Status de Pagamento': 'Inadimplente'
          });
        } else if (curDebt <= 0) {
          await onUpdateRow('CLIENTES_CADASTRADOS', targetDebtClient, {
            ...targetDebtClient,
            'Status de Pagamento': 'Em dia'
          });
        }
      }

      // 4. Liberar a OS para o laboratório / montagem dos óculos
      if (onUpdateRow) {
        const salesSheetName = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';
        const updatedRow = {
          ...order.raw,
          STATUS_OS: 'No Laboratório',
          SITUAÇÃO: restVal > 0 ? 'Pendente' : 'Pago',
          COR_SEMAFORO: 'Vermelho',
          PAGAMENTO_CONFERIDO: 'Sim',
          DUPLICATAS_GERADAS: true,
          DATA_APROVACAO: todayStr,
          APROVADO_POR: currentUser?.username || 'Administração'
        };
        await onUpdateRow(salesSheetName, order.raw, updatedRow);
      }

      setApprovalModalOrder(null);
      setSuccessToast(`✅ OS #${order.osNumber} aprovada com sucesso! Duplicatas geradas no Financeiro e liberada para montagem no laboratório.`);
      setTimeout(() => setSuccessToast(''), 5000);
    } catch (err) {
      console.error('Erro ao aprovar OS:', err);
      alert('Erro ao processar aprovação da OS: ' + (err.message || err));
    } finally {
      setIsApproving(false);
    }
  };

  // ─── GESTÃO DE AJUSTES (AMARELO 🟡) - ADMIN ONLY ───
  const persistAdjustmentOptions = async (nextList) => {
    const normalized = normalizeAdjustmentOptionsList(nextList);
    setAdjustmentOptions(normalized);
    try {
      localStorage.setItem(ADJUSTMENT_OPTIONS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {}
    if (isConfigured && db) {
      try {
        const ref = doc(db, "_METADATA", ADJUSTMENT_OPTIONS_METADATA_DOC);
        await setDoc(ref, {
          items: normalized,
          updatedAt: new Date().toISOString(),
          updatedBy: currentUser?.username || currentUser?.name || "Administrador"
        }, { merge: true });
      } catch (err) {
        console.warn("Aviso ao salvar opções de ajuste no Firestore:", err);
      }
    }
  };

  const handleAddAdjustmentOption = async () => {
    if (!isAdmin) return;
    const result = addAdjustmentOption(adjustmentOptions, newAdjustmentItemText);
    if (!result.added) {
      if (result.reason === "duplicate") {
        setAdjustmentOptionFeedback("Este item de ajuste já existe na lista.");
      } else {
        setAdjustmentOptionFeedback("Digite o texto do novo ajuste antes de adicionar.");
      }
      setTimeout(() => setAdjustmentOptionFeedback(""), 3500);
      return;
    }
    await persistAdjustmentOptions(result.list);
    setSelectedAdjustmentItems(prev => (prev.includes(result.label) ? prev : [...prev, result.label]));
    setNewAdjustmentItemText("");
    setAdjustmentOptionFeedback(`Item "${result.label}" adicionado e marcado.`);
    setTimeout(() => setAdjustmentOptionFeedback(""), 3500);
  };

  const handleDeleteAdjustmentOption = async (itemLabel) => {
    if (!isAdmin) return;
    const nextList = removeAdjustmentOption(adjustmentOptions, itemLabel);
    await persistAdjustmentOptions(nextList);
    setSelectedAdjustmentItems(prev => prev.filter(i => i.toLowerCase() !== String(itemLabel).toLowerCase()));
    setAdjustmentOptionFeedback(`Item "${itemLabel}" removido da lista.`);
    setTimeout(() => setAdjustmentOptionFeedback(""), 3000);
  };

  const handleOpenAdjustmentModal = (order) => {
    if (!isAdmin) return;
    const rawSale = order.raw || order;
    const initialItems = Array.isArray(order.itensAjuste) && order.itensAjuste.length > 0
      ? order.itensAjuste
      : (Array.isArray(rawSale.ITENS_AJUSTE) ? rawSale.ITENS_AJUSTE : []);
    setSelectedAdjustmentItems(initialItems);
    setAdjustmentReasonText(order.motivoAjuste || rawSale.MOTIVO_AJUSTE || "");
    setNewAdjustmentItemText("");
    setAdjustmentOptionFeedback("");
    setAdjustmentModalOrder(order);
  };

  const handleToggleAdjustmentItem = (itemLabel) => {
    setSelectedAdjustmentItems(prev => 
      prev.includes(itemLabel) ? prev.filter(i => i !== itemLabel) : [...prev, itemLabel]
    );
  };

  const handleSaveAdjustment = async () => {
    if (!adjustmentModalOrder || isSavingAdjustment || !isAdmin) return;
    setIsSavingAdjustment(true);

    try {
      const targetSale = adjustmentModalOrder.raw || adjustmentModalOrder;
      const sheetName = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';
      const todayIso = new Date().toISOString();

      const updatedRow = {
        ...targetSale,
        STATUS_OS: 'Pendente de Correção',
        COR_SEMAFORO: 'Amarelo',
        PAGAMENTO_CONFERIDO: 'Pendente de Ajuste',
        MOTIVO_AJUSTE: adjustmentReasonText.trim(),
        ITENS_AJUSTE: selectedAdjustmentItems,
        DATA_SOLICITACAO_AJUSTE: todayIso,
        SOLICITADO_POR_AJUSTE: currentUser?.username || currentUser?.name || 'Administrador'
      };

      if (onUpdateRow) {
        await onUpdateRow(sheetName, targetSale, updatedRow);
      }

      setAdjustmentModalOrder(null);
      setApprovalModalOrder(null);
      setSuccessToast(`🟡 OS #${adjustmentModalOrder.osNumber} marcada como Pendente de Correção (Amarelo) com sucesso!`);
      setTimeout(() => setSuccessToast(''), 5000);
    } catch (err) {
      console.error('Erro ao salvar ajuste:', err);
      alert('Erro ao salvar ajuste na OS: ' + (err.message || err));
    } finally {
      setIsSavingAdjustment(false);
    }
  };

  // ─── CONFERÊNCIA DE DADOS DO CLIENTE, RESPONSÁVEL E DOCUMENTOS ───
  const handleOpenAuditModal = (order) => {
    setAuditModalOrder(order);
  };

  // Exclusão Cirúrgica da OS com Opção de Apagar ou Manter Dívidas
  const handleDeleteOS = (order) => {
    if (!order || !onDeleteRow || isVendedor || !isAdmin) return;

    // 1. Mapeamento completo de todos os vínculos da OS em todo o sistema
    const entities = findOSRelatedEntities({
      osNumber: order.osNumber,
      saleRow: order.raw,
      data,
      clientsData
    });

    setDeleteDebtChoice(true);
    setDeleteModalData({ order, entities });
  };

  const handleConfirmDeleteOSModal = async () => {
    if (!deleteModalData || isDeletingOS) return;
    const { order } = deleteModalData;
    setIsDeletingOS(true);

    try {
      await executeOSCascadeDeletion({
        osNumber: order.osNumber,
        saleRow: order.raw,
        data,
        clientsData,
        onDeleteRow,
        onUpdateRow,
        deleteDebt: deleteDebtChoice
      });

      setDeleteModalData(null);
      setSuccessToast(
        deleteDebtChoice
          ? `✅ OS #${order.osNumber} e suas dívidas foram excluídas com sucesso!`
          : `✅ OS #${order.osNumber} excluída! As dívidas foram mantidas ativas para cobrança.`
      );
      setTimeout(() => setSuccessToast(''), 5000);
    } catch (err) {
      console.error('Erro ao excluir OS em cascata:', err);
      alert('Erro ao excluir OS: ' + (err.message || err));
    } finally {
      setIsDeletingOS(false);
    }
  };

  // Recusar / Cancelar OS (remove duplicatas pendentes e limpa débito do cliente)
  const handleRejectOS = async (order) => {
    if (!order || isVendedor) return;
    const confirmReject = window.confirm(
      `Deseja realmente RECUSAR e CANCELAR a OS #${order.osNumber} (${order.clientName})?\n\nNenhuma duplicata continuará no Financeiro e nenhum débito será cobrado do cliente.`
    );
    if (!confirmReject) return;

    try {
      // Remover quaisquer duplicatas pendentes vinculadas caso já existissem
      const contasReceberList = data?.['CONTAS_RECEBER'] || [];
      const targetOS = String(order.osNumber || '').trim().toLowerCase();
      const pendingInvoices = contasReceberList.filter(inv => {
        return isMatchingOS(inv, targetOS) && inv.STATUS !== 'Recebido' && inv.STATUS !== 'Pago';
      });

      if (onDeleteRow) {
        for (const inv of pendingInvoices) {
          await onDeleteRow('CONTAS_RECEBER', inv);
        }
      }

      // Abater débito do cliente se necessário
      const client = clientsData.find(c => isSameClient(c, order.raw || {})) || order.clientData || order.matchedClient;
      if (client && onUpdateRow && pendingInvoices.length > 0) {
        const currentDebt = parseCurrency(client['Valor Devido'] || client['VALOR DEVIDO']);
        const pendingTotal = pendingInvoices.reduce((sum, inv) => sum + parseCurrency(inv.VALOR), 0);
        const newDebt = Math.max(0, currentDebt - pendingTotal);
        const newStatus = newDebt === 0 ? 'Em dia' : client['Status de Pagamento'];

        await onUpdateRow('CLIENTES_CADASTRADOS', client, {
          ...client,
          'Valor Devido': newDebt.toFixed(2).replace('.', ','),
          'Status de Pagamento': newStatus
        });
      }

      const todayStr = new Date().toLocaleDateString('pt-BR');
      const updatedRow = {
        ...order.raw,
        STATUS_OS: 'Cancelada',
        SITUAÇÃO: 'Cancelada',
        PAGAMENTO_CONFERIDO: 'Não',
        DUPLICATAS_GERADAS: false,
        DATA_CANCELAMENTO: todayStr,
        CANCELADO_POR: currentUser?.username || 'Administração'
      };
      const salesSheetName = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';
      if (onUpdateRow) {
        await onUpdateRow(salesSheetName, order.raw, updatedRow);
      }
      setApprovalModalOrder(null);
      setSuccessToast(`OS #${order.osNumber} foi cancelada. Duplicatas pendentes removidas e financeiro limpo.`);
      setTimeout(() => setSuccessToast(''), 5000);
    } catch (err) {
      console.error('Erro ao cancelar OS:', err);
      alert('Erro ao cancelar OS: ' + err.message);
    }
  };

  // Atualizar Status da OS
  const handleUpdateStatus = (order, newStatus) => {
    if (isVendedor) return;

    if ((order.status === "Aguardando Confirmação" || order.status === "Ajustada / Editada") && newStatus !== order.status) {
      if (newStatus === "Cancelada") {
        handleRejectOS(order);
        return;
      }
      if (newStatus === "Pendente de Correção") {
        handleOpenAdjustmentModal(order);
        return;
      }
      setApprovalModalOrder(order);
      return;
    }

    const isConferido = order.raw['PAGAMENTO_CONFERIDO'] === true || order.raw['PAGAMENTO_CONFERIDO'] === 'Sim';
    
    // Bloqueia avanço para produção/entrega se o financeiro ainda não conferiu (1º Confere)
    const blockedStatuses = ["Em Produção", "Pronto para Retirada", "Pendente de Entrega", "Entregue"];
    if (!isConferido && blockedStatuses.includes(newStatus)) {
      alert(`⚠️ Bloqueio Financeiro!\n\nVocê não pode mover esta OS para "${newStatus}".\nO setor Financeiro precisa primeiro confirmar o pagamento / sinal (1º Confere).`);
      return;
    }

    if (newStatus === "Pendente de Entrega") {
      if (!isAdmin) {
        alert("🔒 O 2º Confere (Pendente de Entrega) é restrito somente a administradores.");
        return;
      }
      handleSecondConfirmation(order);
      return;
    }

    if (newStatus === "Entregue") {
      if (!isAdmin) {
        alert("🔒 Gestão de Entrega é restrita somente a administradores.");
        return;
      }
      openDeliveryManagementModal(order, 'complete');
      return;
    }

    if (!onUpdateRow) return;
    const salesSheetName = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';

    let semaforoCor = 'Vermelho';
    if (newStatus === 'Aguardando Confirmação') semaforoCor = 'Azul';
    else if (newStatus === 'Pendente de Correção') semaforoCor = 'Amarelo';
    else if (newStatus === 'Ajustada / Editada') semaforoCor = 'Roxo';
    else if (newStatus === 'Pendente de Entrega') semaforoCor = 'Branco';
    else if (newStatus === 'Entregue') semaforoCor = 'Verde';
    else if (newStatus === 'Em Produção' || newStatus === 'Pronto para Retirada') semaforoCor = 'Amarelo';

    const updatedRow = {
      ...order.raw,
      ...clearSecondCheckPayload(),
      STATUS_OS: newStatus,
      SITUAÇÃO: newStatus === "Entregue" ? "Pago" : "Pendente",
      COR_SEMAFORO: semaforoCor,
      FOI_AJUSTADA: newStatus === 'Ajustada / Editada' ? true : Boolean(order.raw?.FOI_AJUSTADA)
    };
    onUpdateRow(salesSheetName, order.raw, updatedRow);
  };

  // ─── 2º CONFERE (SOMENTE ADMIN) -> MOVE OS PARA "PENDENTE DE ENTREGA" (FUNDO BRANCO) ───
  const handleSecondConfirmation = async (order) => {
    if (!order || !onUpdateRow || !isAdmin) return;
    const isConferido = order.isConfirmed || order.raw?.['PAGAMENTO_CONFERIDO'] === true || order.raw?.['PAGAMENTO_CONFERIDO'] === 'Sim';
    if (!isConferido) {
      alert("⚠️ Realize primeiro o 1º Confere (Confirmar Pagamento & Liberar) antes de fazer o 2º Confere de entrega.");
      return;
    }
    const salesSheetName = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';
    const secondPayload = buildSecondCheckPayload({
      username: currentUser?.username || currentUser?.name || 'Administrador'
    });
    const updatedRow = {
      ...order.raw,
      ...secondPayload
    };
    await onUpdateRow(salesSheetName, order.raw, updatedRow);
    setSuccessToast(`⚪ 2º Confere realizado! OS #${order.osNumber} marcada como Pendente de Entrega (layout branco).`);
    setTimeout(() => setSuccessToast(''), 4500);
  };

  const handleTogglePgtoConferido = (order) => {
    if (!onUpdateRow || isVendedor) return;
    const salesSheetName = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';
    const isConferido = order.raw['PAGAMENTO_CONFERIDO'] === true || order.raw['PAGAMENTO_CONFERIDO'] === 'Sim';
    const updatedRow = {
      ...order.raw,
      PAGAMENTO_CONFERIDO: isConferido ? 'Não' : 'Sim'
    };
    onUpdateRow(salesSheetName, order.raw, updatedRow);
  };

  // Abrir Modal de Gestão de Entrega (Previsão, Data de Chegada e Data de Retirada) - Somente Admin
  const openDeliveryManagementModal = (order, mode = 'manage') => {
    if (!order || !isAdmin) return;
    setDeliveryModalMode(mode);
    setDeliveryForecastInput(toInputDateValue(order.dtEntrega));
    setDeliveryArrivalInput(toInputDateValue(order.dtChegada));
    const existingRetirada = toInputDateValue(order.dtRetirada || order.dtEntregaReal);
    setDeliveryDateInput(existingRetirada || (mode === 'complete' ? new Date().toISOString().split('T')[0] : ''));
    setDeliveryReceiverInput(order.quemRetirou || 'Próprio Cliente');
    setDeliveryNotesInput(order.obsEntrega || '');
    setDeliveryAutoReadyOnArrival(true);
    setDeliveryModalOrder(order);
  };

  // Salvar Gestão de Entrega / Confirmar Baixa com Datas de Chegada e Retirada (Somente Admin)
  const handleConfirmDelivery = (e) => {
    e.preventDefault();
    if (!deliveryModalOrder || !onUpdateRow || !isAdmin) return;

    const salesSheetName = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';
    const finalRetirada = deliveryDateInput
      ? deliveryDateInput
      : (deliveryModalMode === 'complete' ? new Date().toISOString().split('T')[0] : '');

    const currentStatus = deliveryModalOrder.status;
    let nextStatus = currentStatus;
    let nextSituacao = deliveryModalOrder.raw?.SITUAÇÃO || (currentStatus === "Entregue" ? "Pago" : "Pendente");
    let nextSemaforo = deliveryModalOrder.raw?.COR_SEMAFORO || deliveryModalOrder.corSemaforo || 'Vermelho';

    if (finalRetirada) {
      nextStatus = "Entregue";
      nextSituacao = "Pago";
      nextSemaforo = "Verde";
    } else if (currentStatus === "Entregue" && !finalRetirada) {
      // Admin limpou a data de retirada de uma OS entregue -> reabre para Pendente de Entrega (se já teve 2º confere) ou Pronto para Retirada
      const hadSecond = Boolean(deliveryModalOrder.segundoConfere || deliveryModalOrder.raw?.SEGUNDO_CONFERE === true || deliveryModalOrder.raw?.SEGUNDA_CONFERENCIA === 'Sim');
      nextStatus = hadSecond ? "Pendente de Entrega" : "Pronto para Retirada";
      nextSituacao = "Pendente";
      nextSemaforo = hadSecond ? "Branco" : "Amarelo";
    } else if (
      deliveryArrivalInput &&
      deliveryAutoReadyOnArrival &&
      deliveryModalOrder.isConfirmed &&
      ["No Laboratório", "Aguardando Lente", "Em Produção"].includes(currentStatus)
    ) {
      nextStatus = "Pronto para Retirada";
      nextSemaforo = "Amarelo";
    }

    const deliveryPayload = buildDeliveryDatesPayload({
      dataEntrega: deliveryForecastInput,
      dataChegada: deliveryArrivalInput,
      dataRetirada: finalRetirada,
      quemRetirou: finalRetirada ? (deliveryReceiverInput || "Próprio Cliente") : (deliveryReceiverInput || ""),
      obsEntrega: deliveryNotesInput || ""
    });

    const updatedRow = {
      ...deliveryModalOrder.raw,
      ...deliveryPayload,
      PENDENTE_ENTREGA: nextStatus === "Pendente de Entrega",
      pendenteEntrega: nextStatus === "Pendente de Entrega",
      STATUS_OS: nextStatus,
      SITUAÇÃO: nextSituacao,
      COR_SEMAFORO: nextSemaforo
    };

    onUpdateRow(salesSheetName, deliveryModalOrder.raw, updatedRow);
    setSuccessToast(
      finalRetirada
        ? `🟢 OS #${deliveryModalOrder.osNumber} entregue e retirada registrada em ${formatDate(finalRetirada)}!`
        : `📦 Gestão de Entrega da OS #${deliveryModalOrder.osNumber} atualizada com sucesso!`
    );
    setTimeout(() => setSuccessToast(''), 4500);
    setDeliveryModalOrder(null);
  };

  // Enviar Mensagem via WhatsApp
  const handleSendWhatsApp = (order) => {
    const cleanPhone = (order.clientPhone || "").replace(/\D/g, "");
    if (!cleanPhone) {
      alert("Telefone do cliente não encontrado no cadastro.");
      return;
    }
    const fullPhone = cleanPhone.length <= 11 ? ("55" + cleanPhone) : cleanPhone;
    
    const contactGreeting = (order.isSecondaryOS && order.titularClientName) ? order.titularClientName : order.clientName;
    const isPatientDiff = order.isSecondaryOS && order.pacienteNome && order.pacienteNome.toLowerCase() !== contactGreeting.toLowerCase();

    let msg = "";
    if (order.status === "Pronto para Retirada" || order.status === "Pendente de Entrega") {
      msg = "Olá, *" + contactGreeting + "*! Tudo bem? 😊\n\n" + (isPatientDiff ? ("Os óculos do(a) paciente *" + order.pacienteNome + "* da *Ordem de Serviço #" + order.osNumber + "*") : ("Seus óculos da *Ordem de Serviço #" + order.osNumber + "*")) + " já estão *PRONTOS PARA RETIRADA* na *Yasmin Ótica*! 👓✨\n\nVocê já pode passar na loja para fazer a retirada e ajuste. Aguardamos sua visita! 💜";
    } else if (order.status === "No Laboratório" || order.status === "Em Produção") {
      msg = "Olá, *" + contactGreeting + "*! Passando para avisar que " + (isPatientDiff ? ("os óculos do(a) paciente *" + order.pacienteNome + "* da *Ordem de Serviço #" + order.osNumber + "*") : ("sua *Ordem de Serviço #" + order.osNumber + "*")) + " na *Yasmin Ótica* está em produção no laboratório óptico. Em breve avisaremos assim que estiver pronto para retirada! 👓✨";
    } else {
      msg = "Olá, *" + contactGreeting + "*! Segue a confirmação da *Ordem de Serviço #" + order.osNumber + "*" + (isPatientDiff ? (" do(a) paciente *" + order.pacienteNome + "*") : "") + " na *Yasmin Ótica*. Qualquer dúvida estamos à disposição! 👓✨";
    }

    window.open("https://wa.me/" + fullPhone + "?text=" + encodeURIComponent(msg), "_blank");
  };

  // Impressão da OS (Folha Única A4 com todos os dados, cliente, responsável, dioptrias e parcelamento)
  const handlePrint = (order) => {
    setOsDataForLabPrint(null);
    setPrintLabClient(null);
    setReceiptPrintData(null);
    setLabelModalData(null);
    setReceiptPrintData(null);
    setLabelModalData(null);
    const cleanedFP = cleanPaymentMethodForOS(order.raw["FORMAS_PAGAMENTO"] || order.raw["MEIO_PAGAMENTO"] || order.formasPagamento || "");
    const pacienteNomeVal = order.pacienteNome || order.raw?.["PACIENTE"] || order.raw?.["NOME_BENEFICIARIO"] || order.raw?.["CLIENTE_BENEFICIARIO"] || order.raw?.["nomePessoa"] || order.raw?.["beneficiario"] || "";
    
    // Obter cadastro completo do cliente e responsável legal de clientsData com alta tolerância
    const targetClient = (clientsData || []).find(c => isSameClient(c, order.raw || {}))
      || (clientsData || []).find(c => {
        const cpfOrder = String(order.raw?.["CPF / CNPJ"] || order.raw?.["CPF"] || order.clientCPF || "").replace(/\D/g, "");
        const cpfC = String(c["CPF / CNPJ"] || c["CPF"] || "").replace(/\D/g, "");
        return cpfOrder && cpfC && cpfOrder === cpfC;
      })
      || (clientsData || []).find(c => {
        const n1 = String(c["Nome Completo"] || c["NOME"] || "").trim().toLowerCase();
        const n2 = String(order.clientName || order.raw?.["CLIENTE"] || "").trim().toLowerCase();
        return n1 && n2 && n1 === n2;
      })
      || order.clientData
      || order.matchedClient
      || {};

    const orderParcelas = extractOrderInstallments(order);
    const resolvedPrintResp = resolveDistinctResponsible(order, targetClient);
    const respName = resolvedPrintResp.respName;
    const respCpf = resolvedPrintResp.respCpf;

    const titularNameForPrint = order.titularClientName || targetClient["Nome Completo"] || targetClient["NOME"] || order.raw?.['CLIENTE'] || order.clientName || order.raw?.['NOME'];
    const cData = {
      ...order.raw,
      ...(order.clientData || {}),
      ...(targetClient || {}),
      "Nome Completo": titularNameForPrint,
      "WhatsApp": order.clientPhone || targetClient["WhatsApp"] || targetClient["TELEFONE"] || order.raw?.['TELEFONE'],
      "Cidade": order.clientCity || targetClient["Cidade"] || targetClient["CIDADE"] || order.unit,
      "Instagram": order.instagram || order.raw?.['Instagram'] || targetClient?.['Instagram'] || '',
      "Facebook": order.facebook || order.raw?.['Facebook'] || targetClient?.['Facebook'] || '',
      "TikTok": order.tiktok || order.raw?.['TikTok'] || targetClient?.['TikTok'] || '',
      "Responsável Nome": respName,
      "Responsável": respName,
      "RESPONSAVEL_NOME": respName,
      "RESPONSAVEL": respName,
      "responsavelNome": respName,
      "Responsável CPF": respCpf,
      "RESPONSAVEL_CPF": respCpf,
      "responsavelCpf": respCpf,
      "FORMAS_PAGAMENTO": cleanedFP,
      "FORMA_PAGTO": cleanedFP,
      "FORMA_ENTRADA": order.formaEntrada || order.raw?.["FORMA_ENTRADA"] || "",
      "formaPagamentoEntrada": order.formaEntrada || order.raw?.["formaPagamentoEntrada"] || "",
      "FORMA_RESTANTE": order.formaRestante || order.raw?.["FORMA_RESTANTE"] || "",
      "formaPagamentoRestante": order.formaRestante || order.raw?.["formaPagamentoRestante"] || "",
      "PACIENTE": pacienteNomeVal,
      "pacienteNome": pacienteNomeVal,
      "nomePessoa": pacienteNomeVal,
      "NOME_BENEFICIARIO": pacienteNomeVal,
      parcelas: orderParcelas,
      PARCELAS_JSON: JSON.stringify(orderParcelas)
    };
    setPrintClient(cData);
    setOsDataForPrint({
      ...order.raw,
      raw: order.raw,
      clientData: targetClient,
      numeroOS: order.osNumber,
      selectedCity: order.unit,
      unidade: order.unit,
      pacienteNome: pacienteNomeVal,
      PACIENTE: pacienteNomeVal,
      nomePessoa: pacienteNomeVal,
      NOME_BENEFICIARIO: pacienteNomeVal,
      beneficiario: pacienteNomeVal,
      responsavelNome: respName,
      responsavelCpf: respCpf,
      boletoTitularTipo: order.boletoTitularTipo || order.raw?.["BOLETO_TITULAR_TIPO"] || "cliente",
      boletoPagadorNome: order.boletoPagadorNome || order.raw?.["BOLETO_PAGADOR_NOME"] || "",
      boletoPagadorCpf: order.boletoPagadorCpf || order.raw?.["BOLETO_PAGADOR_CPF"] || "",
      medico: order.raw["MEDICO"] || order.medico || "",
      lente: order.lente || order.raw["LENTE"] || "",
      armacao: order.armacao || order.raw["ARMAÇÃO"] || "",
      itens: order.itens || order.raw?.itens || [],
      detalhes: order.detalhes || order.raw?.["DETALHES"] || order.raw?.["detalhes"] || order.raw?.["DETALHE DO PRODUTO"] || "",
      cor: order.cor || order.raw?.["COR"] || order.raw?.["Cor"] || "",
      tratamento: order.tratamento || order.raw?.["TRATAMENTO"] || order.raw?.["Tratamento"] || "",
      material: order.material || order.raw?.["MATERIAL"] || order.raw?.["Material"] || "",
      referenciaSku: order.referenciaSku || order.raw?.["REFERENCIA_SKU"] || order.raw?.["CODIGO"] || "",
      valorArmacao: order.valorArmacao || order.raw?.["VALOR ARMAÇÃO"] || order.raw?.["VALOR_ARMACAO"] || "",
      valorLente: order.valorLente || order.raw?.["VALOR LENTE"] || order.raw?.["VALOR_LENTE"] || "",
      valorTotal: order.valorTotal || order.raw?.["VALOR TOTAL"] || "0,00",
      valorEntrada: order.valorEntrada || order.raw?.["VALOR ENTRADA"] || "0,00",
      restante: order.restante || order.raw?.["RESTANTE"] || "0,00",
      "VALOR TOTAL": order.valorTotal || order.raw?.["VALOR TOTAL"] || "0,00",
      "VALOR ENTRADA": order.valorEntrada || order.raw?.["VALOR ENTRADA"] || "0,00",
      "RESTANTE": order.restante || order.raw?.["RESTANTE"] || "0,00",
      FORMA_ENTRADA: order.formaEntrada || order.raw?.["FORMA_ENTRADA"] || "",
      formaPagamentoEntrada: order.formaEntrada || order.raw?.["formaPagamentoEntrada"] || "",
      FORMA_RESTANTE: order.formaRestante || order.raw?.["FORMA_RESTANTE"] || "",
      formaPagamentoRestante: order.formaRestante || order.raw?.["formaPagamentoRestante"] || "",
      dataVenda: order.dtVenda || order.raw?.["DATA  DA VENDA"] || order.raw?.["DATA DA VENDA"] || order.raw?.["DATA"] || "",
      dataEntrega: order.dtEntrega,
      formasPagamento: cleanedFP,
      parcelas: orderParcelas,
      PARCELAS_JSON: JSON.stringify(orderParcelas),
      observacoes: order.observacoes || order.raw["OBSERVACOES"] || order.obsEntrega || "",
      odEsf: order.odEsf || order.raw["OD_ESF"] || "",
      odCil: order.odCil || order.raw["OD_CIL"] || "",
      odEixo: order.odEixo || order.raw["OD_EIXO"] || "",
      odDnp: order.odDnp || order.raw["OD_DNP"] || "",
      odAlt: order.odAlt || order.raw["OD_ALT"] || "",
      oeEsf: order.oeEsf || order.raw["OE_ESF"] || "",
      oeCil: order.oeCil || order.raw["OE_CIL"] || "",
      oeEixo: order.oeEixo || order.raw["OE_EIXO"] || "",
      oeDnp: order.oeDnp || order.raw["OE_DNP"] || "",
      oeAlt: order.oeAlt || order.raw["OE_ALT"] || "",
      odPertoEsf: order.odPertoEsf || order.raw["OD_PERTO_ESF"] || "",
      odPertoCil: order.odPertoCil || order.raw["OD_PERTO_CIL"] || "",
      odPertoEixo: order.odPertoEixo || order.raw["OD_PERTO_EIXO"] || "",
      odPertoDnp: order.odPertoDnp || order.raw["OD_PERTO_DNP"] || "",
      odPertoAlt: order.odPertoAlt || order.raw["OD_PERTO_ALT"] || "",
      oePertoEsf: order.oePertoEsf || order.raw["OE_PERTO_ESF"] || "",
      oePertoCil: order.oePertoCil || order.raw["OE_PERTO_CIL"] || "",
      oePertoEixo: order.oePertoEixo || order.raw["OE_PERTO_EIXO"] || "",
      oePertoDnp: order.oePertoDnp || order.raw["OE_PERTO_DNP"] || "",
      oePertoAlt: order.oePertoAlt || order.raw["OE_PERTO_ALT"] || "",
      odDp: order.odDp || order.raw["OD_DP"] || "",
      odOpa: order.odOpa || order.raw["OD_OPA"] || "",
      oeDp: order.oeDp || order.raw["OE_DP"] || "",
      oeOpa: order.oeOpa || order.raw["OE_OPA"] || "",
      odPertoDp: order.odPertoDp || order.raw["OD_PERTO_DP"] || "",
      odPertoOpa: order.odPertoOpa || order.raw["OD_PERTO_OPA"] || "",
      oePertoDp: order.oePertoDp || order.raw["OE_PERTO_DP"] || "",
      oePertoOpa: order.oePertoOpa || order.raw["OE_PERTO_OPA"] || "",
      ponteAro: order.raw?.["PONTE_ARO"] || order.ponteAro || "",
      diagonalMaior: order.raw?.["DIAGONAL_MAIOR"] || order.diagonalMaior || "",
      alturaVertical: order.raw?.["ALTURA_VERTICAL"] || order.alturaVertical || "",
      ponte: order.raw?.["PONTE"] || order.ponte || "",
      aro: order.raw?.["ARO"] || order.aro || "",
      adicao: order.adicao || order.raw["ADICAO"] || "",
      subtotal: order.subtotal || order.raw?.["SUBTOTAL"] || order.raw?.subtotal || 0,
      desconto: order.desconto || order.raw?.["DESCONTO"] || order.raw?.desconto || 0,
      descontoVoucher: order.descontoVoucher || order.raw?.["DESCONTO_VOUCHER"] || order.raw?.descontoVoucher || 0,
      descontoPercentual: order.descontoPercentual || order.raw?.["DESCONTO_PERCENTUAL"] || order.raw?.descontoPercentual || 0,
      TIPO_DESCONTO: order.TIPO_DESCONTO || order.raw?.["TIPO_DESCONTO"] || "",
      isCortesia: Boolean(order.isCortesia || order.CORTESIA || order.raw?.isCortesia || order.raw?.CORTESIA),
      CORTESIA: Boolean(order.isCortesia || order.CORTESIA || order.raw?.isCortesia || order.raw?.CORTESIA)
    });

    setTimeout(() => {
      window.print();
      setTimeout(() => {
        setOsDataForPrint(null);
        setPrintClient(null);
      }, 3000);
    }, 300);
  };

  const handlePrintLab = (order) => {
    setLabModalOrder(order);
    setLabFormData({
      LABORATORIO: order.laboratorio || order.raw["LABORATORIO"] || "",
      OD_ESF: order.odEsf || order.raw["OD_ESF"] || "",
      OD_CIL: order.odCil || order.raw["OD_CIL"] || "",
      OD_EIXO: order.odEixo || order.raw["OD_EIXO"] || "",
      OE_ESF: order.oeEsf || order.raw["OE_ESF"] || "",
      OE_CIL: order.oeCil || order.raw["OE_CIL"] || "",
      OE_EIXO: order.oeEixo || order.raw["OE_EIXO"] || "",
      ADICAO: order.adicao || order.raw["ADICAO"] || "",
      OD_DNP: order.odDnp || order.raw["OD_DNP"] || "",
      OD_ALT: order.odAlt || order.raw["OD_ALT"] || "",
      OE_DNP: order.oeDnp || order.raw["OE_DNP"] || "",
      OE_ALT: order.oeAlt || order.raw["OE_ALT"] || "",
      PONTE_ARO: order.ponteAro || order.raw?.["PONTE_ARO"] || "",
      DIAGONAL_MAIOR: order.diagonalMaior || order.raw?.["DIAGONAL_MAIOR"] || "",
      ALTURA_VERTICAL: order.alturaVertical || order.raw?.["ALTURA_VERTICAL"] || "",
      PONTE: order.ponte || order.raw?.["PONTE"] || "",
      ARO: order.aro || order.raw?.["ARO"] || ""
    });
  };

  const handleConfirmLabPrint = (e) => {
    e.preventDefault();
    if (!labModalOrder) return;
    
    // Atualizar dados na OS atual sincronizando aliases e DIOPTRIA
    const order = labModalOrder;
    const labDioptriaParts = [];
    if (labFormData.OD_ESF || labFormData.OD_CIL) labDioptriaParts.push(`OD: ${labFormData.OD_ESF || '0.00'}/${labFormData.OD_CIL || '0.00'}`);
    if (labFormData.OE_ESF || labFormData.OE_CIL) labDioptriaParts.push(`OE: ${labFormData.OE_ESF || '0.00'}/${labFormData.OE_CIL || '0.00'}`);
    if (labFormData.ADICAO) labDioptriaParts.push(`AD: ${labFormData.ADICAO}`);
    const updatedRaw = {
      ...order.raw,
      ...labFormData,
      Laboratório: labFormData.LABORATORIO || '',
      laboratorio: labFormData.LABORATORIO || '',
      LAB: labFormData.LABORATORIO || '',
      odEsf: labFormData.OD_ESF || '',
      odCil: labFormData.OD_CIL || '',
      odEixo: labFormData.OD_EIXO || '',
      odDnp: labFormData.OD_DNP || '',
      odAlt: labFormData.OD_ALT || '',
      oeEsf: labFormData.OE_ESF || '',
      oeCil: labFormData.OE_CIL || '',
      oeEixo: labFormData.OE_EIXO || '',
      oeDnp: labFormData.OE_DNP || '',
      oeAlt: labFormData.OE_ALT || '',
      adicao: labFormData.ADICAO || '',
      ponteAro: labFormData.PONTE_ARO || '',
      diagonalMaior: labFormData.DIAGONAL_MAIOR || '',
      alturaVertical: labFormData.ALTURA_VERTICAL || '',
      ponte: labFormData.PONTE || '',
      aro: labFormData.ARO || '',
      DIOPTRIA: labDioptriaParts.join(' ')
    };
    
    const salesSheetName = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';
    if (onUpdateRow && !isVendedor) {
      onUpdateRow(salesSheetName, order.raw, updatedRaw);
    }
    
    // Preparar impressão usando updatedRaw
    setOsDataForPrint(null);
    setPrintClient(null);
    setReceiptPrintData(null);
    setLabelModalData(null);
    const labPacienteNome = order.pacienteNome || updatedRaw?.['PACIENTE'] || updatedRaw?.['NOME_BENEFICIARIO'] || updatedRaw?.['nomePessoa'] || '';
    const labTitularNome = order.titularClientName || order.clientData?.['Nome Completo'] || updatedRaw?.['CLIENTE'] || order.clientName || updatedRaw?.['NOME'];
    const cData = {
      ...updatedRaw,
      ...(order.clientData || {}),
      "Nome Completo": labTitularNome,
      "WhatsApp": order.clientPhone || updatedRaw?.['TELEFONE'],
      "Cidade": order.clientCity || order.unit,
      "PACIENTE": labPacienteNome,
      "pacienteNome": labPacienteNome
    };
    setPrintLabClient(cData);
    setOsDataForLabPrint({
      ...updatedRaw,
      raw: updatedRaw,
      numeroOS: order.osNumber,
      selectedCity: order.unit,
      unidade: order.unit,
      clientName: labTitularNome,
      pacienteNome: labPacienteNome,
      PACIENTE: labPacienteNome,
      laboratorio: updatedRaw["LABORATORIO"] || "",
      medico: updatedRaw["MEDICO"] || "",
      lente: order.lente || updatedRaw["LENTE"] || "",
      armacao: order.armacao || updatedRaw["ARMAÇÃO"] || "",
      cor: order.cor || updatedRaw["COR"] || "",
      material: order.material || updatedRaw["MATERIAL"] || "",
      tratamento: order.tratamento || updatedRaw["TRATAMENTO"] || "",
      referenciaSku: order.referenciaSku || updatedRaw["REFERENCIA_SKU"] || "",
      detalhes: order.detalhes || updatedRaw["DETALHES"] || "",
      valorTotal: order.valorTotal,
      valorEntrada: order.valorEntrada || updatedRaw["VALOR ENTRADA"] || "0,00",
      restante: order.restante || updatedRaw["RESTANTE"] || "0,00",
      dataVenda: order.dtVenda || updatedRaw["DATA  DA VENDA"] || updatedRaw["DATA DA VENDA"] || updatedRaw["DATA"] || "",
      dataEntrega: order.dtEntrega,
      formasPagamento: cleanBoletoDisplay(updatedRaw["FORMAS_PAGAMENTO"] || updatedRaw["FORMA_PAGTO"] || updatedRaw["MEIO_PAGAMENTO"] || ""),
      isCortesia: Boolean(order.isCortesia || order.CORTESIA || updatedRaw.isCortesia || updatedRaw.CORTESIA),
      CORTESIA: Boolean(order.isCortesia || order.CORTESIA || updatedRaw.isCortesia || updatedRaw.CORTESIA),
      voucher: order.voucher || updatedRaw["VOUCHER"] || updatedRaw.voucher || "",
      descontoVoucher: order.descontoVoucher || updatedRaw["DESCONTO_VOUCHER"] || updatedRaw.descontoVoucher || 0,
      itens: order.itens || updatedRaw.itens || [],
      observacoes: updatedRaw["OBSERVACOES"] || order.observacoes || order.obsEntrega || "",
      odEsf: updatedRaw["OD_ESF"] || "",
      odCil: updatedRaw["OD_CIL"] || "",
      odEixo: updatedRaw["OD_EIXO"] || "",
      odDnp: updatedRaw["OD_DNP"] || "",
      odAlt: updatedRaw["OD_ALT"] || "",
      odDp: updatedRaw["OD_DP"] || order.odDp || "",
      odOpa: updatedRaw["OD_OPA"] || order.odOpa || "",
      oeEsf: updatedRaw["OE_ESF"] || "",
      oeCil: updatedRaw["OE_CIL"] || "",
      oeEixo: updatedRaw["OE_EIXO"] || "",
      oeDnp: updatedRaw["OE_DNP"] || "",
      oeAlt: updatedRaw["OE_ALT"] || "",
      oeDp: updatedRaw["OE_DP"] || order.oeDp || "",
      oeOpa: updatedRaw["OE_OPA"] || order.oeOpa || "",
      odPertoEsf: updatedRaw["OD_PERTO_ESF"] || "",
      odPertoCil: updatedRaw["OD_PERTO_CIL"] || "",
      odPertoEixo: updatedRaw["OD_PERTO_EIXO"] || "",
      odPertoDnp: updatedRaw["OD_PERTO_DNP"] || "",
      odPertoAlt: updatedRaw["OD_PERTO_ALT"] || "",
      odPertoDp: updatedRaw["OD_PERTO_DP"] || order.odPertoDp || "",
      odPertoOpa: updatedRaw["OD_PERTO_OPA"] || order.odPertoOpa || "",
      oePertoEsf: updatedRaw["OE_PERTO_ESF"] || "",
      oePertoCil: updatedRaw["OE_PERTO_CIL"] || "",
      oePertoEixo: updatedRaw["OE_PERTO_EIXO"] || "",
      oePertoDnp: updatedRaw["OE_PERTO_DNP"] || "",
      oePertoAlt: updatedRaw["OE_PERTO_ALT"] || "",
      oePertoDp: updatedRaw["OE_PERTO_DP"] || order.oePertoDp || "",
      oePertoOpa: updatedRaw["OE_PERTO_OPA"] || order.oePertoOpa || "",
      adicao: updatedRaw["ADICAO"] || "",
      ponteAro: updatedRaw["PONTE_ARO"] || "",
      diagonalMaior: updatedRaw["DIAGONAL_MAIOR"] || "",
      alturaVertical: updatedRaw["ALTURA_VERTICAL"] || "",
      ponte: updatedRaw["PONTE"] || "",
      aro: updatedRaw["ARO"] || ""
    });

    setLabModalOrder(null);

    setTimeout(() => {
      window.print();
      setTimeout(() => {
        setOsDataForLabPrint(null);
        setPrintLabClient(null);
      }, 3000);
    }, 300);
  };

  // Localiza todas as Ordens de Serviço vinculadas da mesma venda com cobrança unificada
  const getLinkedOrdersForSale = (order) => {
    if (!order) return [];
    const linkedNumbers = Array.isArray(order.allLinkedOS) ? order.allLinkedOS : [];
    const targetSaleId = order.saleId || order.parentSaleId;
    
    const matches = allOrders.filter(o => {
      if (o.id === order.id || o.osNumber === order.osNumber) return true;
      if (targetSaleId && (o.saleId === targetSaleId || o.parentSaleId === targetSaleId)) return true;
      if (linkedNumbers.length > 0 && linkedNumbers.includes(o.osNumber)) return true;
      if (Array.isArray(o.allLinkedOS) && o.allLinkedOS.includes(order.osNumber)) return true;
      const baseThis = stripOSSubIndex(order.osNumber);
      const baseOther = stripOSSubIndex(o.osNumber);
      if (baseThis && baseThis === baseOther && (order.isMultiOS || o.isMultiOS || hasOSSubIndex(order.osNumber) || hasOSSubIndex(o.osNumber))) return true;
      return false;
    });

    const unique = [];
    const seen = new Set();
    for (const item of matches) {
      const key = item.osNumber || item.id;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(item);
      }
    }
    return unique.sort((a, b) => (a.osIndex || 1) - (b.osIndex || 1));
  };

  // Impressão em lote de todas as OSs vinculadas à mesma venda (várias páginas A4)
  const handlePrintAllOS = (order) => {
    const linked = getLinkedOrdersForSale(order);
    const ordersToPrint = linked.length > 0 ? linked : [order];
    
    setOsDataForLabPrint(null);
    setPrintLabClient(null);
    setReceiptPrintData(null);
    setLabelModalData(null);

    const primary = ordersToPrint[0];
    const primaryCleanedFP = cleanPaymentMethodForOS(primary.raw?.["FORMAS_PAGAMENTO"] || primary.raw?.["MEIO_PAGAMENTO"] || primary.formasPagamento || "");
    
    // Obter cadastro completo do cliente e responsável legal para o lote
    const targetClient = (clientsData || []).find(c => isSameClient(c, primary.raw || {}))
      || (clientsData || []).find(c => {
        const cpfOrder = String(primary.raw?.["CPF / CNPJ"] || primary.raw?.["CPF"] || primary.clientCPF || "").replace(/\D/g, "");
        const cpfC = String(c["CPF / CNPJ"] || c["CPF"] || "").replace(/\D/g, "");
        return cpfOrder && cpfC && cpfOrder === cpfC;
      })
      || (clientsData || []).find(c => {
        const n1 = String(c["Nome Completo"] || c["NOME"] || "").trim().toLowerCase();
        const n2 = String(primary.clientName || primary.raw?.["CLIENTE"] || "").trim().toLowerCase();
        return n1 && n2 && n1 === n2;
      })
      || primary.clientData
      || primary.matchedClient
      || {};

    const primaryParcelas = extractOrderInstallments(primary);
    const resolvedPrimaryMultiResp = resolveDistinctResponsible(primary, targetClient);
    const primaryRespName = resolvedPrimaryMultiResp.respName;
    const primaryRespCpf = resolvedPrimaryMultiResp.respCpf;

    const primaryTitularName = primary.titularClientName || targetClient["Nome Completo"] || targetClient["NOME"] || primary.raw?.['CLIENTE'] || primary.clientName || primary.raw?.['NOME'];
    const cData = {
      ...primary.raw,
      ...(primary.clientData || {}),
      ...(targetClient || {}),
      "Nome Completo": primaryTitularName,
      "WhatsApp": primary.clientPhone || targetClient["WhatsApp"] || targetClient["TELEFONE"] || primary.raw?.['TELEFONE'],
      "Cidade": primary.clientCity || targetClient["Cidade"] || targetClient["CIDADE"] || primary.unit,
      "Instagram": primary.instagram || primary.raw?.['Instagram'] || targetClient?.['Instagram'] || '',
      "Facebook": primary.facebook || primary.raw?.['Facebook'] || targetClient?.['Facebook'] || '',
      "TikTok": primary.tiktok || primary.raw?.['TikTok'] || targetClient?.['TikTok'] || '',
      "FORMAS_PAGAMENTO": primaryCleanedFP,
      "FORMA_PAGTO": primaryCleanedFP,
      "FORMA_ENTRADA": primary.formaEntrada || primary.raw?.["FORMA_ENTRADA"] || "",
      "formaPagamentoEntrada": primary.formaEntrada || primary.raw?.["formaPagamentoEntrada"] || "",
      "FORMA_RESTANTE": primary.formaRestante || primary.raw?.["FORMA_RESTANTE"] || "",
      "formaPagamentoRestante": primary.formaRestante || primary.raw?.["formaPagamentoRestante"] || "",
      responsavelNome: primaryRespName,
      responsavelCpf: primaryRespCpf,
      "Responsável Legal": primaryRespName,
      "Responsável CPF": primaryRespCpf,
      "RESPONSAVEL_NOME": primaryRespName,
      "RESPONSAVEL_CPF": primaryRespCpf,
      parcelas: primaryParcelas,
      PARCELAS_JSON: JSON.stringify(primaryParcelas)
    };
    setPrintClient(cData);

    const mappedMulti = ordersToPrint.map((o, idx) => {
      const orderTargetClient = (clientsData || []).find(c => isSameClient(c, o.raw || {}))
        || (clientsData || []).find(c => {
          const cpfOrder = String(o.raw?.["CPF / CNPJ"] || o.raw?.["CPF"] || o.clientCPF || "").replace(/\D/g, "");
          const cpfC = String(c["CPF / CNPJ"] || c["CPF"] || "").replace(/\D/g, "");
          return cpfOrder && cpfC && cpfOrder === cpfC;
        })
        || (clientsData || []).find(c => {
          const n1 = String(c["Nome Completo"] || c["NOME"] || "").trim().toLowerCase();
          const n2 = String(o.clientName || o.raw?.["CLIENTE"] || "").trim().toLowerCase();
          return n1 && n2 && n1 === n2;
        })
        || o.clientData
        || o.matchedClient
        || targetClient;

      const pacName = o.pacienteNome || o.raw?.["PACIENTE"] || o.raw?.["NOME_BENEFICIARIO"] || o.raw?.["nomePessoa"] || "";
      const orderParcelas = extractOrderInstallments(o);
      const isRespClearedOnO = o.raw?.RESPONSAVEL_CLEARED === true || o.RESPONSAVEL_CLEARED === true;
      const resolvedMultiResp = resolveDistinctResponsible(o, orderTargetClient);
      const respName = isRespClearedOnO ? "" : (resolvedMultiResp.respName || primaryRespName);
      const respCpf = isRespClearedOnO ? "" : (resolvedMultiResp.respCpf || primaryRespCpf);
      const isFirstMulti = idx === 0;

      return {
        ...o.raw,
        raw: o.raw,
        clientData: orderTargetClient,
        numeroOS: o.osNumber,
        selectedCity: o.unit,
        unidade: o.unit,
        pacienteNome: pacName,
        PACIENTE: pacName,
        nomePessoa: pacName,
        NOME_BENEFICIARIO: pacName,
        beneficiario: pacName,
        responsavelNome: respName,
        responsavelCpf: respCpf,
        medico: o.medico || o.raw?.["MEDICO"] || "",
        lente: o.lente || o.raw?.["LENTE"] || "",
        armacao: o.armacao || o.raw?.["ARMAÇÃO"] || "",
        itens: o.itens || o.raw?.itens || [],
        detalhes: o.detalhes || o.raw?.["DETALHES"] || o.raw?.["detalhes"] || o.raw?.["DETALHE DO PRODUTO"] || "",
        cor: o.cor || o.raw?.["COR"] || o.raw?.["Cor"] || "",
        tratamento: o.tratamento || o.raw?.["TRATAMENTO"] || o.raw?.["Tratamento"] || "",
        material: o.material || o.raw?.["MATERIAL"] || o.raw?.["Material"] || "",
        referenciaSku: o.referenciaSku || o.raw?.["REFERENCIA_SKU"] || o.raw?.["CODIGO"] || "",
        valorArmacao: o.valorArmacao || o.raw?.["VALOR ARMAÇÃO"] || o.raw?.["VALOR_ARMACAO"] || "",
        valorLente: o.valorLente || o.raw?.["VALOR LENTE"] || o.raw?.["VALOR_LENTE"] || "",
        valorTotal: isFirstMulti ? (o.valorTotal || o.raw?.["VALOR TOTAL"] || "0,00") : "0,00",
        valorEntrada: isFirstMulti ? (o.valorEntrada || o.raw?.["VALOR ENTRADA"] || "0,00") : "0,00",
        restante: isFirstMulti ? (o.restante || o.raw?.["RESTANTE"] || "0,00") : "0,00",
        "VALOR TOTAL": isFirstMulti ? (o.valorTotal || o.raw?.["VALOR TOTAL"] || "0,00") : "0,00",
        "VALOR ENTRADA": isFirstMulti ? (o.valorEntrada || o.raw?.["VALOR ENTRADA"] || "0,00") : "0,00",
        "RESTANTE": isFirstMulti ? (o.restante || o.raw?.["RESTANTE"] || "0,00") : "0,00",
        FORMA_ENTRADA: isFirstMulti ? (o.formaEntrada || o.raw?.["FORMA_ENTRADA"] || "") : "",
        formaPagamentoEntrada: isFirstMulti ? (o.formaEntrada || o.raw?.["formaPagamentoEntrada"] || "") : "",
        FORMA_RESTANTE: isFirstMulti ? (o.formaRestante || o.raw?.["FORMA_RESTANTE"] || "") : "",
        formaPagamentoRestante: isFirstMulti ? (o.formaRestante || o.raw?.["formaPagamentoRestante"] || "") : "",
        dataVenda: o.dtVenda || o.raw?.["DATA  DA VENDA"] || o.raw?.["DATA DA VENDA"] || o.raw?.["DATA"] || "",
        dataEntrega: o.dtEntrega,
        formasPagamento: isFirstMulti ? cleanPaymentMethodForOS(o.raw?.["FORMAS_PAGAMENTO"] || o.raw?.["MEIO_PAGAMENTO"] || o.formasPagamento || "") : `Cobrança Unificada`,
        parcelas: isFirstMulti ? orderParcelas : [],
        PARCELAS_JSON: JSON.stringify(isFirstMulti ? orderParcelas : []),
        isSecondaryOS: !isFirstMulti,
        financeiroUnificado: true,
        observacoes: o.observacoes || o.raw?.["OBSERVACOES"] || o.obsEntrega || "",
        odEsf: o.odEsf || o.raw?.["OD_ESF"] || "",
        odCil: o.odCil || o.raw?.["OD_CIL"] || "",
        odEixo: o.odEixo || o.raw?.["OD_EIXO"] || "",
        odDnp: o.odDnp || o.raw?.["OD_DNP"] || "",
        odAlt: o.odAlt || o.raw?.["OD_ALT"] || "",
        oeEsf: o.oeEsf || o.raw?.["OE_ESF"] || "",
        oeCil: o.oeCil || o.raw?.["OE_CIL"] || "",
        oeEixo: o.oeEixo || o.raw?.["OE_EIXO"] || "",
        oeDnp: o.oeDnp || o.raw?.["OE_DNP"] || "",
        oeAlt: o.oeAlt || o.raw?.["OE_ALT"] || "",
        odPertoEsf: o.odPertoEsf || o.raw?.["OD_PERTO_ESF"] || "",
        odPertoCil: o.odPertoCil || o.raw?.["OD_PERTO_CIL"] || "",
        odPertoEixo: o.odPertoEixo || o.raw?.["OD_PERTO_EIXO"] || "",
        odPertoDnp: o.odPertoDnp || o.raw?.["OD_PERTO_DNP"] || "",
        odPertoAlt: o.odPertoAlt || o.raw?.["OD_PERTO_ALT"] || "",
        oePertoEsf: o.oePertoEsf || o.raw?.["OE_PERTO_ESF"] || "",
        oePertoCil: o.oePertoCil || o.raw?.["OE_PERTO_CIL"] || "",
        oePertoEixo: o.oePertoEixo || o.raw?.["OE_PERTO_EIXO"] || "",
        oePertoDnp: o.oePertoDnp || o.raw?.["OE_PERTO_DNP"] || "",
        oePertoAlt: o.oePertoAlt || o.raw?.["OE_PERTO_ALT"] || "",
        odDp: o.odDp || o.raw?.["OD_DP"] || "",
        odOpa: o.odOpa || o.raw?.["OD_OPA"] || "",
        oeDp: o.oeDp || o.raw?.["OE_DP"] || "",
        oeOpa: o.oeOpa || o.raw?.["OE_OPA"] || "",
        odPertoDp: o.odPertoDp || o.raw?.["OD_PERTO_DP"] || "",
        odPertoOpa: o.odPertoOpa || o.raw?.["OD_PERTO_OPA"] || "",
        oePertoDp: o.oePertoDp || o.raw?.["OE_PERTO_DP"] || "",
        oePertoOpa: o.oePertoOpa || o.raw?.["OE_PERTO_OPA"] || "",
        adicao: o.adicao || o.raw?.["ADICAO"] || "",
        subtotal: o.subtotal || o.raw?.["SUBTOTAL"] || o.raw?.subtotal || 0,
        desconto: o.desconto || o.raw?.["DESCONTO"] || o.raw?.desconto || 0,
        descontoVoucher: o.descontoVoucher || o.raw?.["DESCONTO_VOUCHER"] || o.raw?.descontoVoucher || 0,
        descontoPercentual: o.descontoPercentual || o.raw?.["DESCONTO_PERCENTUAL"] || o.raw?.descontoPercentual || 0,
        TIPO_DESCONTO: o.TIPO_DESCONTO || o.raw?.["TIPO_DESCONTO"] || "",
        isCortesia: Boolean(o.isCortesia || o.CORTESIA || o.raw?.isCortesia || o.raw?.CORTESIA),
        CORTESIA: Boolean(o.isCortesia || o.CORTESIA || o.raw?.isCortesia || o.raw?.CORTESIA),
        ponteAro: o.raw?.["PONTE_ARO"] || o.ponteAro || "",
        diagonalMaior: o.raw?.["DIAGONAL_MAIOR"] || o.diagonalMaior || "",
        alturaVertical: o.raw?.["ALTURA_VERTICAL"] || o.alturaVertical || "",
        ponte: o.raw?.["PONTE"] || o.ponte || "",
        aro: o.raw?.["ARO"] || o.aro || "",
        osIndex: o.osIndex || (idx + 1),
        totalOS: ordersToPrint.length,
        isMultiOS: true
      };
    });

    setOsDataForPrint({
      ...mappedMulti[0],
      multiOrders: mappedMulti
    });

    setTimeout(() => {
      window.print();
      setTimeout(() => {
        setOsDataForPrint(null);
        setPrintClient(null);
      }, 3000);
    }, 300);
  };

  // Impressão em lote de todas as fichas de laboratório vinculadas
  const handlePrintAllLab = (order) => {
    const linked = getLinkedOrdersForSale(order);
    const ordersToPrint = linked.length > 0 ? linked : [order];

    setOsDataForPrint(null);
    setPrintClient(null);
    setReceiptPrintData(null);
    setLabelModalData(null);

    const primary = ordersToPrint[0];
    const targetClient = (clientsData || []).find(c => isSameClient(c, primary.raw || {}))
      || (clientsData || []).find(c => {
        const cpfOrder = String(primary.raw?.["CPF / CNPJ"] || primary.raw?.["CPF"] || primary.clientCPF || "").replace(/\D/g, "");
        const cpfC = String(c["CPF / CNPJ"] || c["CPF"] || "").replace(/\D/g, "");
        return cpfOrder && cpfC && cpfOrder === cpfC;
      })
      || (clientsData || []).find(c => {
        const n1 = String(c["Nome Completo"] || c["NOME"] || "").trim().toLowerCase();
        const n2 = String(primary.clientName || primary.raw?.["CLIENTE"] || "").trim().toLowerCase();
        return n1 && n2 && n1 === n2;
      })
      || primary.clientData
      || primary.matchedClient
      || {};

    const resolvedLabPrimaryResp = resolveDistinctResponsible(primary, targetClient);
    const primaryRespName = resolvedLabPrimaryResp.respName;
    const primaryRespCpf = resolvedLabPrimaryResp.respCpf;

    const cData = {
      ...primary.raw,
      ...(primary.clientData || {}),
      ...(targetClient || {}),
      "Nome Completo": primary.titularClientName || targetClient["Nome Completo"] || targetClient["NOME"] || primary.raw?.['CLIENTE'] || primary.clientName || primary.raw?.['NOME'],
      "WhatsApp": primary.clientPhone || targetClient["WhatsApp"] || targetClient["TELEFONE"] || primary.raw?.['TELEFONE'],
      "Cidade": primary.clientCity || targetClient["Cidade"] || targetClient["CIDADE"] || primary.unit,
      responsavelNome: primaryRespName,
      responsavelCpf: primaryRespCpf,
      "Responsável Legal": primaryRespName,
      "Responsável CPF": primaryRespCpf,
      "RESPONSAVEL_NOME": primaryRespName,
      "RESPONSAVEL_CPF": primaryRespCpf
    };
    setPrintLabClient(cData);

    const mappedMulti = ordersToPrint.map((o, idx) => {
      const orderTargetClient = (clientsData || []).find(c => isSameClient(c, o.raw || {}))
        || (clientsData || []).find(c => {
          const cpfOrder = String(o.raw?.["CPF / CNPJ"] || o.raw?.["CPF"] || o.clientCPF || "").replace(/\D/g, "");
          const cpfC = String(c["CPF / CNPJ"] || c["CPF"] || "").replace(/\D/g, "");
          return cpfOrder && cpfC && cpfOrder === cpfC;
        })
        || (clientsData || []).find(c => {
          const n1 = String(c["Nome Completo"] || c["NOME"] || "").trim().toLowerCase();
          const n2 = String(o.clientName || o.raw?.["CLIENTE"] || "").trim().toLowerCase();
          return n1 && n2 && n1 === n2;
        })
        || o.clientData
        || o.matchedClient
        || targetClient;

      const pacName = o.pacienteNome || o.raw?.["PACIENTE"] || o.raw?.["NOME_BENEFICIARIO"] || o.raw?.["nomePessoa"] || "";
      const isLabRespCleared = o.raw?.RESPONSAVEL_CLEARED === true || o.RESPONSAVEL_CLEARED === true;
      const resolvedLabRespItem = resolveDistinctResponsible(o, orderTargetClient);
      const respName = isLabRespCleared ? "" : (resolvedLabRespItem.respName || primaryRespName);
      const respCpf = isLabRespCleared ? "" : (resolvedLabRespItem.respCpf || primaryRespCpf);

      const pAro = o.raw?.["PONTE_ARO"] || o.ponteAro || "";
      const dMaior = o.raw?.["DIAGONAL_MAIOR"] || o.diagonalMaior || "";
      const aVert = o.raw?.["ALTURA_VERTICAL"] || o.alturaVertical || "";
      const pte = o.raw?.["PONTE"] || o.ponte || "";
      const ar = o.raw?.["ARO"] || o.aro || "";

      return {
        ...o.raw,
        raw: o.raw,
        numeroOS: o.osNumber,
        selectedCity: o.unit,
        unidade: o.unit,
        pacienteNome: pacName,
        PACIENTE: pacName,
        nomePessoa: pacName,
        NOME_BENEFICIARIO: pacName,
        beneficiario: pacName,
        responsavelNome: respName,
        responsavelCpf: respCpf,
        laboratorio: o.laboratorio || o.raw?.["LABORATORIO"] || "",
        medico: o.medico || o.raw?.["MEDICO"] || "",
        lente: o.lente || o.raw?.["LENTE"] || "",
        armacao: o.armacao || o.raw?.["ARMAÇÃO"] || "",
        itens: o.itens || o.raw?.itens || [],
        detalhes: o.detalhes || o.raw?.["DETALHES"] || o.raw?.["detalhes"] || o.raw?.["DETALHE DO PRODUTO"] || "",
        cor: o.cor || o.raw?.["COR"] || o.raw?.["Cor"] || "",
        tratamento: o.tratamento || o.raw?.["TRATAMENTO"] || o.raw?.["Tratamento"] || "",
        material: o.material || o.raw?.["MATERIAL"] || o.raw?.["Material"] || "",
        referenciaSku: o.referenciaSku || o.raw?.["REFERENCIA_SKU"] || o.raw?.["CODIGO"] || "",
        valorArmacao: o.valorArmacao || o.raw?.["VALOR ARMAÇÃO"] || o.raw?.["VALOR_ARMACAO"] || "",
        valorLente: o.valorLente || o.raw?.["VALOR LENTE"] || o.raw?.["VALOR_LENTE"] || "",
        valorTotal: idx === 0 ? o.valorTotal : "0,00",
        valorEntrada: idx === 0 ? (o.valorEntrada || o.raw?.["VALOR ENTRADA"] || "0,00") : "0,00",
        restante: idx === 0 ? (o.restante || o.raw?.["RESTANTE"] || "0,00") : "0,00",
        dataVenda: o.dtVenda || o.raw?.["DATA  DA VENDA"] || o.raw?.["DATA DA VENDA"] || o.raw?.["DATA"] || "",
        dataEntrega: o.dtEntrega,
        formasPagamento: idx === 0 ? cleanBoletoDisplay(o.raw?.["FORMAS_PAGAMENTO"] || o.raw?.["FORMA_PAGTO"] || o.raw?.["MEIO_PAGAMENTO"] || "") : "Cobrança Unificada",
        isSecondaryOS: idx > 0,
        financeiroUnificado: true,
        observacoes: o.observacoes || o.raw?.["OBSERVACOES"] || o.obsEntrega || "",
        odEsf: o.odEsf || o.raw?.["OD_ESF"] || "",
        odCil: o.odCil || o.raw?.["OD_CIL"] || "",
        odEixo: o.odEixo || o.raw?.["OD_EIXO"] || "",
        odDnp: o.odDnp || o.raw?.["OD_DNP"] || "",
        odAlt: o.odAlt || o.raw?.["OD_ALT"] || "",
        odDp: o.odDp || o.raw?.["OD_DP"] || "",
        odOpa: o.odOpa || o.raw?.["OD_OPA"] || "",
        oeEsf: o.oeEsf || o.raw?.["OE_ESF"] || "",
        oeCil: o.oeCil || o.raw?.["OE_CIL"] || "",
        oeEixo: o.oeEixo || o.raw?.["OE_EIXO"] || "",
        oeDnp: o.oeDnp || o.raw?.["OE_DNP"] || "",
        oeAlt: o.oeAlt || o.raw?.["OE_ALT"] || "",
        oeDp: o.oeDp || o.raw?.["OE_DP"] || "",
        oeOpa: o.oeOpa || o.raw?.["OE_OPA"] || "",
        odPertoEsf: o.odPertoEsf || o.raw?.["OD_PERTO_ESF"] || "",
        odPertoCil: o.odPertoCil || o.raw?.["OD_PERTO_CIL"] || "",
        odPertoEixo: o.odPertoEixo || o.raw?.["OD_PERTO_EIXO"] || "",
        odPertoDnp: o.odPertoDnp || o.raw?.["OD_PERTO_DNP"] || "",
        odPertoAlt: o.odPertoAlt || o.raw?.["OD_PERTO_ALT"] || "",
        odPertoDp: o.odPertoDp || o.raw?.["OD_PERTO_DP"] || "",
        odPertoOpa: o.odPertoOpa || o.raw?.["OD_PERTO_OPA"] || "",
        oePertoEsf: o.oePertoEsf || o.raw?.["OE_PERTO_ESF"] || "",
        oePertoCil: o.oePertoCil || o.raw?.["OE_PERTO_CIL"] || "",
        oePertoEixo: o.oePertoEixo || o.raw?.["OE_PERTO_EIXO"] || "",
        oePertoDnp: o.oePertoDnp || o.raw?.["OE_PERTO_DNP"] || "",
        oePertoAlt: o.oePertoAlt || o.raw?.["OE_PERTO_ALT"] || "",
        oePertoDp: o.oePertoDp || o.raw?.["OE_PERTO_DP"] || "",
        oePertoOpa: o.oePertoOpa || o.raw?.["OE_PERTO_OPA"] || "",
        adicao: o.adicao || o.raw?.["ADICAO"] || "",
        ponteAro: pAro,
        diagonalMaior: dMaior,
        alturaVertical: aVert,
        ponte: pte,
        aro: ar,
        PONTE_ARO: pAro,
        DIAGONAL_MAIOR: dMaior,
        ALTURA_VERTICAL: aVert,
        PONTE: pte,
        ARO: ar,
        osIndex: o.osIndex || (idx + 1),
        totalOS: ordersToPrint.length,
        isMultiOS: true,
        clientData: orderTargetClient
      };
    });

    setOsDataForLabPrint({
      ...mappedMulti[0],
      multiOrders: mappedMulti
    });

    setTimeout(() => {
      window.print();
      setTimeout(() => {
        setOsDataForLabPrint(null);
        setPrintLabClient(null);
      }, 3000);
    }, 300);
  };

  // Impressão em lote de etiquetas térmicas de todas as OSs vinculadas
  const handlePrintAllLabels = (order) => {
    setOsDataForPrint(null);
    setPrintClient(null);
    setOsDataForLabPrint(null);
    setPrintLabClient(null);
    setReceiptPrintData(null);

    const linked = getLinkedOrdersForSale(order);
    const ordersToPrint = linked.length > 0 ? linked : [order];
    const clientMatch = clientsData.find(c => isSameClient(c, {
      'Nome Completo': order.clientName || order.raw?.["CLIENTE"],
      'WhatsApp': order.clientPhone || order.raw?.["TELEFONE"],
      'CPF / CNPJ': order.clientCPF || order.raw?.["CPF"] || order.raw?.["CPF / CNPJ"]
    })) || {};

    const multiItems = ordersToPrint.map((o, idx) => {
      const oClient = clientsData.find(c => isSameClient(c, {
        'Nome Completo': o.clientName || o.raw?.["CLIENTE"],
        'WhatsApp': o.clientPhone || o.raw?.["TELEFONE"],
        'CPF / CNPJ': o.clientCPF || o.raw?.["CPF"] || o.raw?.["CPF / CNPJ"]
      })) || clientMatch;

      const oTitularName = o.titularClientName || oClient?.["Nome Completo"] || o.raw?.["CLIENTE"] || o.clientName || "";
      return {
        ...oClient,
        ...o.raw,
        numeroOS: o.osNumber,
        osNumber: o.osNumber,
        clientName: oTitularName,
        NOME: o.armacao || o.product || o.raw?.["ARMAÇÃO"] || o.raw?.["PRODUTO"] || "",
        pacienteNome: o.pacienteNome || o.raw?.["PACIENTE"] || o.raw?.["NOME_BENEFICIARIO"] || o.raw?.["nomePessoa"] || "",
        PACIENTE: o.pacienteNome || o.raw?.["PACIENTE"] || o.raw?.["NOME_BENEFICIARIO"] || o.raw?.["nomePessoa"] || "",
        laboratorio: o.laboratorio || o.raw?.["LABORATORIO"] || "",
        armacao: o.armacao || o.raw?.["ARMAÇÃO"] || "",
        lente: o.lente || o.raw?.["LENTE"] || "",
        unidade: o.unit || o.raw?.["UNIDADE"] || "",
        dtEntrega: formatDate(o.dtEntrega || o.raw?.["PREVISAO_ENTREGA"] || o.raw?.["DATA_ENTREGA"] || o.raw?.["Previsão Entrega"]),
        dataEntrega: formatDate(o.dtEntrega || o.raw?.["PREVISAO_ENTREGA"] || o.raw?.["DATA_ENTREGA"] || o.raw?.["Previsão Entrega"]),
        PREVISAO_ENTREGA: formatDate(o.dtEntrega || o.raw?.["PREVISAO_ENTREGA"] || o.raw?.["DATA_ENTREGA"] || o.raw?.["Previsão Entrega"]),
        odEsf: o.odEsf || o.raw?.OD_ESF || o.raw?.odEsf || '',
        odCil: o.odCil || o.raw?.OD_CIL || o.raw?.odCil || '',
        odEixo: o.odEixo || o.raw?.OD_EIXO || o.raw?.odEixo || '',
        odDnp: o.odDnp || o.raw?.OD_DNP || o.raw?.odDnp || '',
        odAlt: o.odAlt || o.raw?.OD_ALT || o.raw?.odAlt || '',
        oeEsf: o.oeEsf || o.raw?.OE_ESF || o.raw?.oeEsf || '',
        oeCil: o.oeCil || o.raw?.OE_CIL || o.raw?.oeCil || '',
        oeEixo: o.oeEixo || o.raw?.OE_EIXO || o.raw?.oeEixo || '',
        oeDnp: o.oeDnp || o.raw?.OE_DNP || o.raw?.oeDnp || '',
        oeAlt: o.oeAlt || o.raw?.OE_ALT || o.raw?.oeAlt || '',
        adicao: o.adicao || o.raw?.ADICAO || o.raw?.adicao || '',
        osIndex: o.osIndex || (idx + 1),
        totalOS: ordersToPrint.length
      };
    });

    setLabelModalData({
      ...multiItems[0],
      multiItems
    });
  };

  // Impressão de Comprovante de Pagamento / Venda ao Consumidor
  const handlePrintReceipt = (order) => {
    setOsDataForPrint(null);
    setPrintClient(null);
    setOsDataForLabPrint(null);
    setPrintLabClient(null);
    setLabelModalData(null);
    setReceiptPrintData(null);
    setLabelModalData(null);

    const targetClient = (clientsData || []).find(c => isSameClient(c, order.raw || {}))
      || (clientsData || []).find(c => {
        const cpfOrder = String(order.raw?.["CPF / CNPJ"] || order.raw?.["CPF"] || order.clientCPF || "").replace(/\D/g, "");
        const cpfC = String(c["CPF / CNPJ"] || c["CPF"] || "").replace(/\D/g, "");
        return cpfOrder && cpfC && cpfOrder === cpfC;
      })
      || (clientsData || []).find(c => {
        const n1 = String(c["Nome Completo"] || c["NOME"] || "").trim().toLowerCase();
        const n2 = String(order.clientName || order.raw?.["CLIENTE"] || "").trim().toLowerCase();
        return n1 && n2 && n1 === n2;
      })
      || order.clientData
      || order.matchedClient
      || {};

    const orderParcelas = extractOrderInstallments(order);
    const resolvedPrintResp = resolveDistinctResponsible(order, targetClient);
    const respName = resolvedPrintResp.respName;
    const respCpf = resolvedPrintResp.respCpf;
    const pacName = order.pacienteNome || order.raw?.["PACIENTE"] || order.raw?.["NOME_BENEFICIARIO"] || order.raw?.["nomePessoa"] || "";

    let orderItens = [];
    try {
      orderItens = Array.isArray(order.itens) ? order.itens : (Array.isArray(order.raw?.itens) ? order.raw.itens : safeParseJsonArray(order.raw?.ITENS_JSON));
    } catch (_) {
      orderItens = [];
    }

    const receiptPayments = Array.isArray(order.raw?.pagamentosLista) && order.raw.pagamentosLista.length > 0
      ? order.raw.pagamentosLista
      : (Array.isArray(order.raw?.payments) ? order.raw.payments : []);
    const receiptTitularName = order.titularClientName || targetClient["Nome Completo"] || order.raw?.["CLIENTE"] || order.clientName;
    const receiptPayload = {
      ...order.raw,
      numeroOS: order.osNumber,
      'OS DA VENDA': order.osNumber,
      OS: order.osNumber,
      VENDA_OS: order.osNumber,
      CLIENTE: receiptTitularName,
      clientName: receiptTitularName,
      CPF: order.clientCPF || targetClient["CPF / CNPJ"] || targetClient["CPF"],
      clientCPF: order.clientCPF || targetClient["CPF / CNPJ"] || targetClient["CPF"],
      TELEFONE: order.clientPhone || targetClient["WhatsApp"] || targetClient["TELEFONE"],
      cidade: order.unit,
      CIDADE: order.unit,
      UNIDADE: order.unit,
      unidade: order.unit,
      vendedor: order.raw?.["VENDEDOR"] || order.vendedor || currentUser?.username || 'Yasmin Ótica',
      VENDEDOR: order.raw?.["VENDEDOR"] || order.vendedor || currentUser?.username || 'Yasmin Ótica',
      valorTotal: order.valorTotal || order.raw?.["VALOR TOTAL"] || '0,00',
      valorEntrada: order.valorEntrada || order.raw?.["VALOR ENTRADA"] || '0,00',
      restante: order.restante || order.raw?.["RESTANTE"] || '0,00',
      'VALOR TOTAL': order.valorTotal || order.raw?.["VALOR TOTAL"] || '0,00',
      'VALOR ENTRADA': order.valorEntrada || order.raw?.["VALOR ENTRADA"] || '0,00',
      'RESTANTE': order.restante || order.raw?.["RESTANTE"] || '0,00',
      FORMA_ENTRADA: order.formaEntrada || order.raw?.["FORMA_ENTRADA"] || '',
      formaPagamentoEntrada: order.formaEntrada || order.raw?.["formaPagamentoEntrada"] || '',
      FORMA_RESTANTE: order.formaRestante || order.raw?.["FORMA_RESTANTE"] || '',
      formaPagamentoRestante: order.formaRestante || order.raw?.["formaPagamentoRestante"] || '',
      formaPagamento: order.raw?.["FORMAS_PAGAMENTO"] || order.formasPagamento || '',
      FORMAS_PAGAMENTO: order.raw?.["FORMAS_PAGAMENTO"] || order.formasPagamento || '',
      pagamentosLista: receiptPayments,
      payments: receiptPayments,
      subtotal: parseCurrency(order.subtotal ?? order.raw?.["SUBTOTAL"] ?? order.raw?.subtotal ?? 0),
      desconto: parseCurrency(order.desconto ?? order.raw?.["DESCONTO"] ?? order.raw?.desconto ?? 0),
      descontoVoucher: parseCurrency(order.descontoVoucher ?? order.raw?.["DESCONTO_VOUCHER"] ?? order.raw?.descontoVoucher ?? 0),
      descontoPercentual: parseCurrency(order.descontoPercentual ?? order.raw?.["DESCONTO_PERCENTUAL"] ?? order.raw?.descontoPercentual ?? 0),
      TIPO_DESCONTO: order.TIPO_DESCONTO || order.raw?.["TIPO_DESCONTO"] || '',
      isCortesia: Boolean(order.isCortesia || order.CORTESIA || order.raw?.isCortesia || order.raw?.CORTESIA),
      CORTESIA: Boolean(order.isCortesia || order.CORTESIA || order.raw?.isCortesia || order.raw?.CORTESIA),
      voucher: order.voucher || order.raw?.["VOUCHER"] || order.raw?.voucher || '',
      VOUCHER: order.voucher || order.raw?.["VOUCHER"] || order.raw?.voucher || '',
      trocoTotal: parseCurrency(order.raw?.trocoTotal ?? order.raw?.TROCO ?? 0),
      TROCO: parseCurrency(order.raw?.TROCO ?? order.raw?.trocoTotal ?? 0),
      pacienteNome: pacName,
      PACIENTE: pacName,
      responsavelNome: respName,
      responsavelCpf: respCpf,
      RESPONSAVEL_NOME: respName,
      RESPONSAVEL_CPF: respCpf,
      'Responsável Nome': respName,
      'Responsável CPF': respCpf,
      parcelas: orderParcelas,
      PARCELAS_JSON: JSON.stringify(orderParcelas),
      itens: orderItens,
      ITENS_JSON: order.raw?.ITENS_JSON || JSON.stringify(orderItens),
      produto: order.product || order.raw?.["PRODUTO"] || 'Óculos Completo',
      clientData: targetClient
    };

    setReceiptPrintData(receiptPayload);
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        setReceiptPrintData(null);
      }, 3000);
    }, 350);
  };

  return (
    <div className="space-y-8 font-sans pb-24">
      
      {/* ─── CABEÇALHO DA ABA ─── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-900/90 border border-slate-800 p-5 rounded-3xl shadow-xl backdrop-blur-md">
        <div className="flex items-center gap-4">
          <button onClick={onBack} className="p-2.5 glass-card hover:bg-white/10 text-slate-400 hover:text-white rounded-xl transition-all">
            <ArrowLeft size={20} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest bg-pink-500/20 text-pink-400 border border-pink-500/30">
                {isAdmin ? 'Painel Administrativo' : 'Atendimento & Vendas'}
              </span>
            </div>
            <h1 className="text-xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-2 sm:gap-3 mt-1">
              <ClipboardList className="text-pink-400 shrink-0" size={28} />
              Gestão de Ordens de Serviço (OS)
            </h1>
            <p className="text-slate-400 text-xs mt-0.5">
              Controle de produção, prazos e status do laboratório com sinalização visual Verde, Amarela e Vermelha.
            </p>
          </div>
        </div>

        {/* Ações Rápidas & Filtro por Loja / Unidade */}
        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto max-w-full">
          {typeof onForceResync === 'function' && (
            <button
              type="button"
              onClick={handleManualSyncCloud}
              disabled={isSyncingCloud}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 transition-all disabled:opacity-60 shrink-0"
              title="Buscar novamente clientes e vendas atualizados do Firestore"
            >
              <RefreshCw size={13} className={isSyncingCloud ? "animate-spin" : ""} />
              {isSyncingCloud ? "Sincronizando..." : "Sincronizar Nuvem"}
            </button>
          )}
          <div className="flex items-center gap-1.5 bg-black/40 p-1.5 rounded-2xl border border-white/10 overflow-x-auto erp-scroll max-w-full">
          <span className="text-xs font-bold text-slate-400 px-2 flex items-center gap-1 shrink-0">
            <MapPin size={13} className="text-pink-400" /> Loja:
          </span>
          {(() => {
            const baseUnits = [
              { id: "ALL", label: "Todas" },
              { id: "Cajati", label: "Cajati" },
              { id: "Registro", label: "Registro" },
              { id: "Jacupiranga", label: "Jacupiranga" },
              { id: "Venda Externa", label: "Venda Ext." }
            ];
            const knownIds = new Set(baseUnits.map(u => u.id.toLowerCase()));
            const extraUnits = [...new Set(
              allOrders
                .map(o => String(o?.unit || '').trim())
                .filter(u => u && !knownIds.has(u.toLowerCase()))
            )].sort().map(u => ({ id: u, label: u }));
            return [...baseUnits, ...extraUnits];
          })().map(u => (
            <button
              key={u.id}
              onClick={() => setSelectedUnit(u.id)}
              className={"px-3 py-1.5 rounded-xl text-xs font-black transition-all shrink-0 " + (
                selectedUnit === u.id
                  ? "bg-pink-500 text-white shadow-lg shadow-pink-500/25"
                  : "text-slate-400 hover:text-white hover:bg-white/5"
              )}
            >
              {u.label}
            </button>
          ))}
          </div>
        </div>
      </div>

      {/* ─── CARDS DE STATUS COM CORES PADRÃO (AZUL, VERDE, AMARELA, ROXA, BRANCA E VERMELHA) ─── */}
      <div className="flex overflow-x-auto snap-x pb-2 sm:grid sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-5 xl:grid-cols-10 gap-2.5 sm:gap-3 erp-scroll">
        
        {/* Total Geral */}
        <div 
          onClick={() => setSelectedStatusFilter("ALL")}
          className={"glass-card p-4 rounded-2xl cursor-pointer transition-all border shrink-0 min-w-[150px] sm:min-w-0 snap-start " + (
            selectedStatusFilter === "ALL" ? "border-sky-500 ring-2 ring-sky-500/30" : "border-white/5 hover:border-white/20"
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total de OS</span>
            <ClipboardList size={16} className="text-sky-400" />
          </div>
          <p className="text-2xl font-black text-white">{stats.total}</p>
          <p className="text-[10px] text-slate-500 font-bold mt-1">
            {selectedUnit === "ALL" ? "Todas as emitidas" : `Loja ${selectedUnit}`}
          </p>
        </div>

        {/* Azul: Aguardando Confirmação */}
        <div 
          onClick={() => setSelectedStatusFilter("Aguardando Confirmação")}
          className={"glass-card p-4 rounded-2xl cursor-pointer transition-all border shrink-0 min-w-[150px] sm:min-w-0 snap-start " + (
            selectedStatusFilter === "Aguardando Confirmação" 
              ? "border-sky-500 ring-2 ring-sky-500/40 bg-sky-500/10 shadow-[0_0_15px_rgba(14,165,233,0.25)]" 
              : "border-white/5 hover:border-sky-500/30"
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-sky-400 flex items-center gap-1">
              🔵 Aguardando Conf.
            </span>
            <span className="w-2.5 h-2.5 rounded-full bg-sky-400 animate-pulse" />
          </div>
          <p className="text-2xl font-black text-sky-300">{stats.aguardandoConfirmacao}</p>
          <p className="text-[10px] text-sky-400/80 font-bold mt-1">Conferência Pgto</p>
        </div>

        {/* Amarelo: Pendente de Ajuste / Correção (Admin) */}
        <div 
          onClick={() => setSelectedStatusFilter("Pendente de Correção")}
          className={"glass-card p-4 rounded-2xl cursor-pointer transition-all border shrink-0 min-w-[150px] sm:min-w-0 snap-start " + (
            selectedStatusFilter === "Pendente de Correção" 
              ? "border-amber-500 ring-2 ring-amber-500/40 bg-amber-500/10 shadow-[0_0_15px_rgba(245,158,11,0.25)]" 
              : "border-white/5 hover:border-amber-500/30"
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-amber-400 flex items-center gap-1">
              🟡 Pendente Ajuste
            </span>
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" />
          </div>
          <p className="text-2xl font-black text-amber-300">{stats.pendenteAjuste}</p>
          <p className="text-[10px] text-amber-400/80 font-bold mt-1">Correção Admin</p>
        </div>

        {/* Roxo: Ajustada / Editada (Pronta para Reavaliação) */}
        <div 
          onClick={() => setSelectedStatusFilter("Ajustada / Editada")}
          className={"glass-card p-4 rounded-2xl cursor-pointer transition-all border shrink-0 min-w-[150px] sm:min-w-0 snap-start " + (
            selectedStatusFilter === "Ajustada / Editada" 
              ? "border-purple-500 ring-2 ring-purple-500/40 bg-purple-500/10 shadow-[0_0_15px_rgba(168,85,247,0.25)]" 
              : "border-white/5 hover:border-purple-500/30"
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-purple-300 flex items-center gap-1">
              🟣 Ajustadas
            </span>
            <span className="w-2.5 h-2.5 rounded-full bg-purple-400 animate-pulse" />
          </div>
          <p className="text-2xl font-black text-purple-200">{stats.ajustadas}</p>
          <p className="text-[10px] text-purple-400/80 font-bold mt-1">Reavaliação</p>
        </div>

        {/* Vermelho: No Laboratório */}
        <div 
          onClick={() => setSelectedStatusFilter("No Laboratório")}
          className={"glass-card p-4 rounded-2xl cursor-pointer transition-all border shrink-0 min-w-[150px] sm:min-w-0 snap-start " + (
            selectedStatusFilter === "No Laboratório" ? "border-rose-500 ring-2 ring-rose-500/30" : "border-white/5 hover:border-white/20"
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-rose-400 flex items-center gap-1">
              🔴 No Laboratório
            </span>
            <Clock size={16} className="text-rose-400" />
          </div>
          <p className="text-2xl font-black text-rose-300">{stats.noLab}</p>
          <p className="text-[10px] text-rose-400/70 font-bold mt-1">Aguardando fabricação</p>
        </div>

        {/* Amarelo: Em Produção */}
        <div 
          onClick={() => setSelectedStatusFilter("Em Produção")}
          className={"glass-card p-4 rounded-2xl cursor-pointer transition-all border shrink-0 min-w-[150px] sm:min-w-0 snap-start " + (
            selectedStatusFilter === "Em Produção" ? "border-amber-500 ring-2 ring-amber-500/30" : "border-white/5 hover:border-white/20"
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-amber-400 flex items-center gap-1">
              🟡 Em Produção
            </span>
            <RefreshCw size={16} className="text-amber-400" />
          </div>
          <p className="text-2xl font-black text-amber-300">{stats.emProducao}</p>
          <p className="text-[10px] text-amber-400/70 font-bold mt-1">Montagem de óculos</p>
        </div>

        {/* Amarelo: Pronto para Retirada */}
        <div 
          onClick={() => setSelectedStatusFilter("Pronto para Retirada")}
          className={"glass-card p-4 rounded-2xl cursor-pointer transition-all border shrink-0 min-w-[150px] sm:min-w-0 snap-start " + (
            selectedStatusFilter === "Pronto para Retirada" ? "border-yellow-500 ring-2 ring-yellow-500/30" : "border-white/5 hover:border-white/20"
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-yellow-400 flex items-center gap-1">
              🟡 Pronto Retirada
            </span>
            <Sparkles size={16} className="text-yellow-400" />
          </div>
          <p className="text-2xl font-black text-yellow-300">{stats.pronto}</p>
          <p className="text-[10px] text-yellow-400/70 font-bold mt-1">Aguardando cliente</p>
        </div>

        {/* Branco: Pendente de Entrega (Após 2º Confere Admin) */}
        <div 
          onClick={() => setSelectedStatusFilter("Pendente de Entrega")}
          className={"p-4 rounded-2xl cursor-pointer transition-all border shrink-0 min-w-[150px] sm:min-w-0 snap-start " + (
            selectedStatusFilter === "Pendente de Entrega"
              ? "bg-white text-slate-900 border-slate-300 ring-2 ring-white/70 shadow-xl"
              : "glass-card border-white/20 hover:border-white/50"
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className={"text-[10px] font-black uppercase tracking-widest flex items-center gap-1 " + (
              selectedStatusFilter === "Pendente de Entrega" ? "text-slate-800" : "text-white"
            )}>
              ⚪ Pend. Entrega
            </span>
            <PackageCheck size={16} className={selectedStatusFilter === "Pendente de Entrega" ? "text-slate-900" : "text-white"} />
          </div>
          <p className={"text-2xl font-black " + (selectedStatusFilter === "Pendente de Entrega" ? "text-slate-950" : "text-white")}>
            {stats.pendenteEntrega}
          </p>
          <p className={"text-[10px] font-bold mt-1 " + (selectedStatusFilter === "Pendente de Entrega" ? "text-slate-600" : "text-slate-300")}>
            Após 2º Confere
          </p>
        </div>

        {/* Verde: Entregue */}
        <div 
          onClick={() => setSelectedStatusFilter("Entregue")}
          className={"glass-card p-4 rounded-2xl cursor-pointer transition-all border shrink-0 min-w-[150px] sm:min-w-0 snap-start " + (
            selectedStatusFilter === "Entregue" ? "border-emerald-500 ring-2 ring-emerald-500/30" : "border-white/5 hover:border-white/20"
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400 flex items-center gap-1">
              🟢 Entregue
            </span>
            <CheckCircle2 size={16} className="text-emerald-400" />
          </div>
          <p className="text-2xl font-black text-emerald-300">{stats.entregues}</p>
          <p className="text-[10px] text-emerald-400/70 font-bold mt-1">Finalizadas com sucesso</p>
        </div>

        {/* Vermelho Alerta: Atrasadas */}
        <div 
          onClick={() => setSelectedStatusFilter("DELAYED")}
          className={"glass-card p-4 rounded-2xl cursor-pointer transition-all border shrink-0 min-w-[150px] sm:min-w-0 snap-start " + (
            selectedStatusFilter === "DELAYED" ? "border-red-500 ring-2 ring-red-500/40 bg-red-500/10" : "border-red-500/30 hover:border-red-500/50"
          )}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-red-400 flex items-center gap-1">
              🚨 Atrasadas
            </span>
            <AlertCircle size={16} className="text-red-400 animate-pulse" />
          </div>
          <p className="text-2xl font-black text-red-300">{stats.atrasadas}</p>
          <p className="text-[10px] text-red-400 font-bold mt-1">Passaram da previsão</p>
        </div>

      </div>

      {/* ─── BARRA DE PESQUISA & CONTROLES DE VISUALIZAÇÃO ─── */}
      <div className="glass-card p-4 rounded-2xl flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 shadow-xl">
        <div className="relative flex-1 max-w-xl">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Pesquisar por OS, Cliente, Responsável, CPF, Telefone, Lente ou Armação..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-black/40 border border-white/10 rounded-xl pl-10 pr-10 py-2.5 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-pink-500/50 shadow-inner"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors"
              title="Limpar pesquisa"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 justify-between lg:justify-end">
          {selectedStatusFilter !== "ALL" && (
            <button 
              onClick={() => setSelectedStatusFilter("ALL")}
              className="text-xs text-rose-300 hover:text-white px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 transition-all font-bold"
            >
              Limpar Filtro ({selectedStatusFilter}) ✕
            </button>
          )}

          {/* Alternador de Modo de Visualização */}
          <div className="flex items-center bg-black/40 p-1 rounded-xl border border-white/10">
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                viewMode === "cards"
                  ? "bg-pink-500 text-white shadow-lg shadow-pink-500/25"
                  : "text-slate-400 hover:text-white"
              }`}
              title="Exibir informações detalhadas abaixo de cada OS"
            >
              <LayoutGrid size={14} />
              <span>Informações Abaixo</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                viewMode === "table"
                  ? "bg-pink-500 text-white shadow-lg shadow-pink-500/25"
                  : "text-slate-400 hover:text-white"
              }`}
              title="Exibir em formato de tabela"
            >
              <TableIcon size={14} />
              <span>Tabela</span>
            </button>
          </div>

          {/* Botão Expandir / Recolher Todos */}
          <button
            type="button"
            onClick={() => {
              if (Object.keys(collapsedOrders).length > 0) {
                expandAll();
              } else {
                collapseAll(filteredOrders);
              }
            }}
            className="flex items-center gap-1 text-xs text-slate-300 hover:text-white px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition-all font-bold"
            title={Object.keys(collapsedOrders).length > 0 ? "Expandir todas as informações abaixo" : "Recolher todas as informações"}
          >
            {Object.keys(collapsedOrders).length > 0 ? (
              <>
                <ChevronDown size={14} /> Expandir Todos
              </>
            ) : (
              <>
                <ChevronUp size={14} /> Recolher Todos
              </>
            )}
          </button>

          <span className="text-xs font-black text-slate-400 uppercase tracking-widest bg-white/5 px-3 py-1.5 rounded-xl border border-white/10">
            {filteredOrders.length} {filteredOrders.length === 1 ? "OS" : "OSs"}
          </span>
        </div>
      </div>

      {/* ─── BARRA DE FILTROS AVANÇADOS: CONFIRMAÇÃO & INTERVALO DE DATAS ─── */}
      <div className="glass-card p-3 sm:p-4 rounded-2xl flex flex-col gap-3 shadow-lg border border-white/5 bg-slate-900/60">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
          
          {/* Filtro de Confirmação (Todas / Confirmadas / Pendentes / Com Ajuste Amarela) */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-400 mr-1 flex items-center gap-1">
              <CheckCircle size={14} className="text-pink-400" />
              <span>Confirmação:</span>
            </span>

            <button
              type="button"
              onClick={() => setConfirmationFilter('ALL')}
              className={`px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl text-xs font-bold transition-all border ${
                confirmationFilter === 'ALL'
                  ? 'bg-white/20 text-white border-white/30 shadow'
                  : 'bg-white/5 text-slate-400 border-white/5 hover:text-white'
              }`}
            >
              Todas ({stats.total})
            </button>

            <button
              type="button"
              onClick={() => setConfirmationFilter('PENDING')}
              className={`px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl text-xs font-bold transition-all border flex items-center gap-1 ${
                confirmationFilter === 'PENDING'
                  ? 'bg-sky-500/25 text-sky-200 border-sky-400 ring-2 ring-sky-500/20 shadow'
                  : 'bg-sky-500/10 text-sky-400 border-sky-500/20 hover:bg-sky-500/20'
              }`}
            >
              <span>🔵 Pendentes ({stats.pendentes})</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmationFilter('ADJUSTMENT')}
              className={`px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl text-xs font-bold transition-all border flex items-center gap-1 ${
                confirmationFilter === 'ADJUSTMENT'
                  ? 'bg-amber-500/30 text-amber-200 border-amber-400 ring-2 ring-amber-500/20 shadow'
                  : 'bg-amber-500/10 text-amber-400 border-amber-500/20 hover:bg-amber-500/20'
              }`}
            >
              <span>🟡 Com Ajuste ({stats.pendenteAjuste})</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmationFilter('ADJUSTED')}
              className={`px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl text-xs font-bold transition-all border flex items-center gap-1 ${
                confirmationFilter === 'ADJUSTED'
                  ? 'bg-purple-500/30 text-purple-200 border-purple-400 ring-2 ring-purple-500/25 shadow'
                  : 'bg-purple-500/10 text-purple-300 border-purple-500/20 hover:bg-purple-500/20'
              }`}
            >
              <span>🟣 Ajustadas ({stats.ajustadas})</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmationFilter('CONFIRMED')}
              className={`px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl text-xs font-bold transition-all border flex items-center gap-1 ${
                confirmationFilter === 'CONFIRMED'
                  ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400 ring-2 ring-emerald-500/20 shadow'
                  : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20'
              }`}
            >
              <span>🟢 Confirmadas ({stats.confirmadas})</span>
            </button>
          </div>

          {/* Filtro de Campo de Data (Venda vs Entrega) */}
          <div className="flex items-center gap-2 self-stretch lg:self-auto justify-end">
            <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Calendar size={13} className="text-pink-400" />
              <span>Base da Data:</span>
            </span>
            <select
              value={dateFilterField}
              onChange={e => setDateFilterField(e.target.value)}
              className="bg-black/40 border border-white/10 rounded-xl px-2.5 py-1 text-xs text-white font-bold focus:outline-none focus:border-pink-500/50"
            >
              <option value="dtVenda">Data da Venda</option>
              <option value="dtEntrega">Previsão de Entrega</option>
              <option value="dtChegada">Data de Chegada</option>
              <option value="dtRetirada">Data de Retirada</option>
            </select>
          </div>

        </div>

        {/* Linha 2: Presets Rápidos de Data & Intervalo Personalizado */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pt-2 border-t border-white/5">
          <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-slate-400 mr-1 flex items-center gap-1">
            <Clock size={13} className="text-indigo-400" />
            <span>Período:</span>
          </span>

          {[
            { id: 'ALL', label: 'Todas as Datas' },
            { id: 'TODAY', label: 'Hoje' },
            { id: 'WEEK', label: 'Últimos 7 Dias' },
            { id: 'MONTH', label: 'Este Mês' },
            { id: 'LAST_MONTH', label: 'Mês Anterior' },
            { id: 'CUSTOM', label: 'Personalizado' }
          ].map(p => (
            <button
              key={p.id}
              type="button"
              onClick={() => setDateFilterPreset(p.id)}
              className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all border ${
                dateFilterPreset === p.id
                  ? 'bg-pink-600 text-white border-pink-500 shadow-md shadow-pink-600/30'
                  : 'bg-white/5 text-slate-300 border-white/5 hover:bg-white/10'
              }`}
            >
              {p.label}
            </button>
          ))}

          {dateFilterPreset === 'CUSTOM' && (
            <div className="flex items-center gap-1.5 ml-1 animate-in fade-in duration-150">
              <input
                type="date"
                value={dateFilterStart}
                onChange={e => setDateFilterStart(e.target.value)}
                className="bg-black/50 border border-white/10 rounded-xl px-2.5 py-1 text-xs text-white focus:outline-none focus:border-pink-500/50"
                title="Data inicial"
              />
              <span className="text-slate-500 text-xs font-bold">até</span>
              <input
                type="date"
                value={dateFilterEnd}
                onChange={e => setDateFilterEnd(e.target.value)}
                className="bg-black/50 border border-white/10 rounded-xl px-2.5 py-1 text-xs text-white focus:outline-none focus:border-pink-500/50"
                title="Data final"
              />
            </div>
          )}

          {(dateFilterPreset !== 'ALL' || confirmationFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setDateFilterPreset('ALL');
                setDateFilterStart('');
                setDateFilterEnd('');
                setConfirmationFilter('ALL');
              }}
              className="ml-auto text-[11px] text-rose-400 hover:text-white px-2.5 py-1 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 transition-all font-bold"
            >
              Limpar Filtros ✕
            </button>
          )}
        </div>
      </div>

      {/* ─── LISTAGEM DE ORDENS DE SERVIÇO ─── */}
      {filteredOrders.length > 0 ? (
        viewMode === "cards" ? (
          /* ─── MODO CARDS: INFORMAÇÕES APARECENDO ABAIXO (RECOMENDADO / PADRÃO) ─── */
          <div className="space-y-4">
            {filteredOrders.map(order => {
              const statusConf = OS_STATUS_CONFIG[order.status] || OS_STATUS_CONFIG["No Laboratório"];
              const isCollapsed = Boolean(collapsedOrders[order.id]);
              const hasDetailedDioptria = Boolean(
                order.odEsf || order.odCil || order.odEixo || order.odDnp || order.odAlt || order.odDp || order.odOpa ||
                order.oeEsf || order.oeCil || order.oeEixo || order.oeDnp || order.oeAlt || order.oeDp || order.oeOpa ||
                order.odPertoEsf || order.odPertoCil || order.oePertoEsf || order.oePertoCil ||
                order.adicao
              );
              const hasPertoDioptria = Boolean(
                order.odPertoEsf || order.odPertoCil || order.odPertoEixo || order.odPertoDnp || order.odPertoAlt || order.odPertoDp || order.odPertoOpa ||
                order.oePertoEsf || order.oePertoCil || order.oePertoEixo || order.oePertoDnp || order.oePertoAlt || order.oePertoDp || order.oePertoOpa
              );
              const hasFrameMeasures = Boolean(order.ponteAro || order.diagonalMaior || order.alturaVertical || order.ponte || order.aro);
              const orderDescontoVal = parseCurrency(order.desconto);
              const orderSubtotalVal = parseCurrency(order.subtotal);
              const orderDescontoPct = Number(order.descontoPercentual || 0);
              const isLightCard = isOSPendingDelivery(order);
              const activeBadgeClass = isLightCard ? (statusConf.lightBadgeClass || statusConf.badgeClass) : statusConf.badgeClass;

              return (
                <div 
                  key={order.id} 
                  className={isLightCard
                    ? "rounded-2xl border-2 border-slate-200 hover:border-pink-400 transition-all shadow-xl overflow-hidden bg-white text-slate-900"
                    : "glass-card rounded-2xl border border-white/10 hover:border-pink-500/30 transition-all shadow-2xl overflow-hidden bg-[#0d1322]/80"
                  }
                >
                  {/* Cabeçalho Principal da OS (Linha 1: Identificação, Cliente & Status) */}
                  <div className={`p-4 sm:p-5 flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4 border-b ${
                    isLightCard ? "border-slate-200 bg-slate-50/90" : "border-white/5 bg-white/[0.02]"
                  }`}>
                    
                    {/* Esquerda: Identificação, Unidade, Prazo e Cliente */}
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => toggleCollapse(order.id)}
                        className={`p-1.5 rounded-xl transition-all border ${
                          isLightCard
                            ? "bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 border-slate-300"
                            : "bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white border-white/5"
                        }`}
                        title={isCollapsed ? "Exibir informações abaixo" : "Ocultar informações abaixo"}
                      >
                        {isCollapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
                      </button>

                      {/* Nº OS */}
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`font-mono font-black text-base sm:text-lg px-3 py-1 rounded-xl shadow-inner border ${
                          isLightCard
                            ? "text-pink-700 bg-pink-50 border-pink-200"
                            : "text-pink-400 bg-pink-500/10 border-pink-500/20"
                        }`}>
                          {String(order.osNumber).startsWith('#') ? order.osNumber : `#${order.osNumber}`}
                        </span>
                        <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border ${
                          isLightCard
                            ? "bg-slate-100 text-slate-700 border-slate-300"
                            : "bg-white/5 text-slate-300 border-white/10"
                        }`}>
                          {order.unit}
                        </span>
                        {order.isMultiOS && (
                          <span 
                            className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border flex items-center gap-1 ${
                              isLightCard
                                ? "bg-purple-50 text-purple-800 border-purple-300"
                                : "bg-purple-500/20 text-purple-300 border-purple-500/30"
                            }`}
                            title={`Venda com Múltiplas OS (${order.osIndex}/${order.totalOS})`}
                          >
                            <span className="text-xs">🔗</span> OS {order.osIndex}/{order.totalOS}
                          </span>
                        )}
                        {(order.isSecondaryOS || order.financeiroUnificado) && (
                          <span 
                            className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border ${
                              isLightCard
                                ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                                : "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                            }`}
                            title="Cobrança Unificada na Venda Principal"
                          >
                            Cobrança Unificada
                          </span>
                        )}
                        {order.voucher && (
                          <span 
                            className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border flex items-center gap-1 shadow-xs ${
                              isLightCard
                                ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                                : "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                            }`}
                            title={`Voucher utilizado: ${order.voucher}${order.descontoVoucher ? ` | Desconto: R$ ${formatMoney(order.descontoVoucher)}` : ''}`}
                          >
                            <span>🎟️</span> Voucher: {order.voucher} {parseCurrency(order.descontoVoucher) > 0 ? `(-R$ ${formatMoney(order.descontoVoucher)})` : ''}
                          </span>
                        )}
                        {order.isCortesia ? (
                          <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border flex items-center gap-1 shadow-xs ${
                            isLightCard
                              ? "bg-pink-50 text-pink-800 border-pink-300"
                              : "bg-pink-500/20 text-pink-200 border-pink-500/40"
                          }`}>
                            <span>🎁</span> Cortesia (100%)
                          </span>
                        ) : orderDescontoVal > 0 ? (
                          <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border flex items-center gap-1 shadow-xs ${
                            isLightCard
                              ? "bg-pink-50 text-pink-700 border-pink-300"
                              : "bg-pink-500/15 text-pink-300 border-pink-500/35"
                          }`}>
                            <span>🏷️</span> Desc: -R$ {formatMoney(orderDescontoVal)}{orderDescontoPct > 0 ? ` (${orderDescontoPct}%)` : ''}
                          </span>
                        ) : null}
                        {order.fotoReceita && (
                          <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border flex items-center gap-1 shadow-xs ${
                            isLightCard
                              ? "bg-amber-50 text-amber-800 border-amber-300"
                              : "bg-amber-500/15 text-amber-300 border-amber-500/35"
                          }`}>
                            <span>📄</span> Receita
                          </span>
                        )}
                        {order.boletoTitularTipo && (
                          <span 
                            className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border flex items-center gap-1 shadow-xs ${
                              order.boletoTitularTipo === 'responsavel'
                                ? (isLightCard ? 'bg-amber-50 text-amber-800 border-amber-300' : 'bg-amber-500/20 text-amber-300 border-amber-500/40')
                                : (isLightCard ? 'bg-emerald-50 text-emerald-800 border-emerald-300' : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40')
                            }`}
                            title={`Titular do Carnê / Boleto: ${order.boletoTitularTipo === 'responsavel' ? 'Responsável Legal' : 'Cliente Titular'} (${order.boletoPagadorNome || ''})`}
                          >
                            <Users size={11} className={order.boletoTitularTipo === 'responsavel' ? (isLightCard ? 'text-amber-600' : 'text-amber-400') : (isLightCard ? 'text-emerald-600' : 'text-emerald-400')} />
                            Titular Boleto: {order.boletoTitularTipo === 'responsavel' ? 'Responsável' : 'Cliente'}
                          </span>
                        )}
                      </div>

                      {/* Badge de Prazo */}
                      {order.status === "Entregue" ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 rounded-lg">
                          <CheckCircle2 size={13} /> Entregue ao Cliente
                        </span>
                      ) : order.isDelayed ? (
                        <span className={`inline-flex items-center gap-1.5 text-xs font-black px-2.5 py-1 rounded-lg animate-pulse border ${
                          isLightCard
                            ? "text-red-700 bg-red-50 border-red-300"
                            : "text-red-400 bg-red-500/15 border-red-500/40"
                        }`}>
                          <AlertTriangle size={13} /> Atrasada ({order.deadlineInfo?.text || "Passou do prazo"})
                        </span>
                      ) : (
                        <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-lg border ${
                          isLightCard
                            ? "text-emerald-700 bg-emerald-50 border-emerald-300"
                            : "text-emerald-400/90 bg-emerald-500/10 border-emerald-500/20"
                        }`}>
                          <Clock size={13} /> {order.deadlineInfo?.text || "No Prazo"}
                        </span>
                      )}

                      {/* Separador vertical sutil */}
                      <div className={`hidden md:block h-6 w-px mx-1 ${isLightCard ? "bg-slate-300" : "bg-white/10"}`} />

                      {/* Dados do Cliente */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-bold text-base tracking-wide ${isLightCard ? "text-slate-900" : "text-white"}`}>
                          {order.clientName}
                        </span>
                        {order.titularClientName && order.titularClientName.toLowerCase() !== order.clientName.toLowerCase() && (
                          <span 
                            className={`text-xs font-bold px-2 py-0.5 rounded-lg flex items-center gap-1 shadow-2xs border ${
                              isLightCard
                                ? "text-sky-800 bg-sky-50 border-sky-300"
                                : "text-sky-300 bg-sky-500/15 border-sky-500/30"
                            }`}
                            title={`Titular da Compra / Faturamento: ${order.titularClientName}`}
                          >
                            <User size={12} className={isLightCard ? "text-sky-600" : "text-sky-400"} />
                            <span>Titular: {order.titularClientName}</span>
                          </span>
                        )}
                        {order.responsavelNome && order.responsavelNome !== 'S/RESPONSAVEL' && order.responsavelNome.trim() !== '' && order.responsavelNome.trim().toLowerCase() !== order.clientName.trim().toLowerCase() && order.responsavelNome.trim().toLowerCase() !== (order.titularClientName || '').trim().toLowerCase() && (
                          <span 
                            className={`text-xs font-bold px-2 py-0.5 rounded-lg flex items-center gap-1 shadow-2xs border ${
                              isLightCard
                                ? "text-amber-800 bg-amber-50 border-amber-300"
                                : "text-amber-300 bg-amber-500/15 border-amber-500/30"
                            }`}
                            title={`Responsável Financeiro/Legal: ${order.responsavelNome}${order.responsavelCpf ? ` | CPF: ${order.responsavelCpf}` : ''}`}
                          >
                            <Users size={12} className={isLightCard ? "text-amber-600" : "text-amber-400"} />
                            <span>Resp: {order.responsavelNome}</span>
                            {order.responsavelCpf && <span className={`font-mono text-[10px] ${isLightCard ? "text-amber-700" : "text-amber-200/80"}`}>({order.responsavelCpf})</span>}
                          </span>
                        )}
                        {order.clientPhone && (
                          <a
                            href={`https://wa.me/55${order.clientPhone.replace(/\D/g, '')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-lg border transition-all font-mono ${
                              isLightCard
                                ? "text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border-emerald-300"
                                : "text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/20"
                            }`}
                            title="Conversar no WhatsApp"
                          >
                            <Phone size={11} /> {order.clientPhone}
                          </a>
                        )}
                        {order.clientCPF && (
                          <span className={`text-xs font-mono ${isLightCard ? "text-slate-600" : "text-slate-400"}`}>
                            CPF: {formatCPF_CNPJ(order.clientCPF)}
                          </span>
                        )}

                        {/* Redes Sociais do Cliente na Gestão de OS */}
                        {(order.instagram || order.facebook || order.tiktok) && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {order.instagram && (
                              <a
                                href={buildInstagramUrl(order.instagram)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex items-center gap-1 text-[11px] font-black px-2 py-0.5 rounded-lg border transition-all shadow-xs ${
                                  isLightCard
                                    ? "text-pink-700 hover:text-pink-900 bg-pink-50 hover:bg-pink-100 border-pink-300"
                                    : "text-pink-300 hover:text-pink-200 bg-gradient-to-r from-pink-500/20 to-purple-500/20 hover:from-pink-500/30 hover:to-purple-500/30 border-pink-500/30"
                                }`}
                                title={`Instagram: ${order.instagram}`}
                              >
                                <InstagramIcon size={12} className={isLightCard ? "text-pink-600" : "text-pink-400"} />
                                <span>{formatSocialHandle(order.instagram, '@')}</span>
                              </a>
                            )}
                            {order.facebook && (
                              <a
                                href={buildFacebookUrl(order.facebook)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex items-center gap-1 text-[11px] font-black px-2 py-0.5 rounded-lg border transition-all shadow-xs ${
                                  isLightCard
                                    ? "text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 border-blue-300"
                                    : "text-blue-300 hover:text-blue-200 bg-blue-500/15 hover:bg-blue-500/25 border-blue-500/30"
                                }`}
                                title={`Facebook: ${order.facebook}`}
                              >
                                <FacebookIcon size={12} className={isLightCard ? "text-blue-600" : "text-blue-400"} />
                                <span>{formatSocialHandle(order.facebook, '')}</span>
                              </a>
                            )}
                            {order.tiktok && (
                              <a
                                href={buildTikTokUrl(order.tiktok)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex items-center gap-1 text-[11px] font-black px-2 py-0.5 rounded-lg border transition-all shadow-xs ${
                                  isLightCard
                                    ? "text-rose-700 hover:text-rose-900 bg-rose-50 hover:bg-rose-100 border-rose-300"
                                    : "text-rose-300 hover:text-rose-200 bg-black/50 hover:bg-black/70 border-rose-500/30"
                                }`}
                                title={`TikTok: ${order.tiktok}`}
                              >
                                <TikTokIcon size={12} className={isLightCard ? "text-rose-600" : "text-rose-400"} />
                                <span>{formatSocialHandle(order.tiktok, '@')}</span>
                              </a>
                            )}
                          </div>
                        )}

                        {/* Redes Sociais do Responsável na Gestão de OS */}
                        {(order.responsavelInstagram || order.responsavelFacebook || order.responsavelTiktok) && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {order.responsavelInstagram && (
                              <a
                                href={buildInstagramUrl(order.responsavelInstagram)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-lg border transition-all shadow-xs ${
                                  isLightCard
                                    ? "text-amber-800 hover:text-amber-950 bg-amber-50 hover:bg-amber-100 border-amber-300"
                                    : "text-amber-300 hover:text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/30"
                                }`}
                                title={`Instagram do Responsável: ${order.responsavelInstagram}`}
                              >
                                <InstagramIcon size={11} className={isLightCard ? "text-amber-600" : "text-amber-400"} />
                                <span>Resp: {formatSocialHandle(order.responsavelInstagram, '@')}</span>
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Direita: Status da Produção, Conferência & Entrega */}
                    <div className="flex flex-wrap items-center gap-2.5 self-stretch xl:self-auto justify-start xl:justify-end shrink-0">
                      {/* Seletor de Status (Semáforo) */}
                      {isVendedor ? (
                        <span 
                          className={`inline-flex items-center gap-1.5 h-9 text-xs font-black uppercase tracking-wider rounded-xl px-3.5 border cursor-default select-none whitespace-nowrap ${activeBadgeClass}`}
                          title="Vendedor: Somente visualização. Alterações de status são restritas à administração."
                        >
                          <span className={`w-2 h-2 rounded-full ${statusConf.dotClass}`} />
                          <span>{statusConf.icon} {statusConf.label}</span>
                        </span>
                      ) : (
                        <select
                          value={order.status}
                          onChange={(e) => handleUpdateStatus(order, e.target.value)}
                          className={`h-9 text-xs font-black uppercase tracking-wider rounded-xl px-3.5 border cursor-pointer focus:outline-none transition-all shadow-xs ${activeBadgeClass}`}
                        >
                          <option value="Aguardando Confirmação" className="bg-slate-900 text-sky-300 font-bold">
                            🔵 Aguardando Confirmação (Azul)
                          </option>
                          <option value="Pendente de Correção" className="bg-slate-900 text-amber-300 font-bold">
                            🟡 Pendente de Correção (Amarelo)
                          </option>
                          <option value="Ajustada / Editada" className="bg-slate-900 text-purple-300 font-bold">
                            🟣 Ajustada / Editada (Roxo)
                          </option>
                          <option value="No Laboratório" className="bg-slate-900 text-rose-300 font-bold">
                            🔴 No Laboratório (Vermelho)
                          </option>
                          <option value="Aguardando Lente" className="bg-slate-900 text-rose-300 font-bold">
                            🔴 Aguardando Lente (Vermelho)
                          </option>
                          <option value="Em Produção" className="bg-slate-900 text-amber-300 font-bold">
                            🟡 Em Produção / Montagem (Amarelo)
                          </option>
                          <option value="Pronto para Retirada" className="bg-slate-900 text-yellow-300 font-bold">
                            🟡 Pronto para Retirada (Amarelo)
                          </option>
                          {isAdmin && (
                            <option value="Pendente de Entrega" className="bg-white text-slate-900 font-bold">
                              ⚪ Pendente de Entrega (2º Confere - Branco)
                            </option>
                          )}
                          <option value="Entregue" className="bg-slate-900 text-emerald-300 font-bold">
                            🟢 Entregue ao Cliente (Verde)
                          </option>
                          <option value="Cancelada" className="bg-slate-900 text-slate-400 font-bold">
                            ⚫ Cancelada
                          </option>
                        </select>
                      )}
                      
                      {order.status !== "Aguardando Confirmação" && (
                        isVendedor ? (
                          <div 
                            className={`inline-flex items-center gap-1.5 h-9 text-[11px] font-black uppercase tracking-wider px-3.5 rounded-xl border transition-all whitespace-nowrap select-none cursor-default ${
                              (order.raw['PAGAMENTO_CONFERIDO'] === true || order.raw['PAGAMENTO_CONFERIDO'] === 'Sim') 
                                ? (isLightCard ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30') 
                                : (isLightCard ? 'bg-rose-50 text-rose-700 border-rose-300' : 'bg-rose-500/10 text-rose-400 border-rose-500/30')
                            }`}
                            title="Conferência Financeira (Apenas visualização para vendedores)"
                          >
                            {(order.raw['PAGAMENTO_CONFERIDO'] === true || order.raw['PAGAMENTO_CONFERIDO'] === 'Sim') ? (
                              <><CheckCircle2 size={14}/> Liberação Financeira OK</>
                            ) : (
                              <><DollarSign size={14}/> Pendente Financeiro</>
                            )}
                          </div>
                        ) : (
                          <button 
                            type="button"
                            onClick={() => handleTogglePgtoConferido(order)}
                            className={`inline-flex items-center gap-1.5 h-9 text-[11px] font-black uppercase tracking-wider px-3.5 rounded-xl border transition-all whitespace-nowrap shadow-xs hover:shadow-sm active:scale-[0.98] ${
                              (order.raw['PAGAMENTO_CONFERIDO'] === true || order.raw['PAGAMENTO_CONFERIDO'] === 'Sim') 
                                ? (isLightCard ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100' : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20') 
                                : (isLightCard ? 'bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100' : 'bg-rose-500/10 text-rose-400 border-rose-500/30 hover:bg-rose-500/20')
                            }`}
                          >
                            {(order.raw['PAGAMENTO_CONFERIDO'] === true || order.raw['PAGAMENTO_CONFERIDO'] === 'Sim') ? (
                              <><CheckCircle2 size={14}/> Liberação Financeira OK</>
                            ) : (
                              <><DollarSign size={14}/> Pendente Financeiro</>
                            )}
                          </button>
                        )
                      )}

                      {isAdmin && order.isConfirmed && !isLightCard && order.status !== "Entregue" && order.status !== "Cancelada" && (
                        <button
                          type="button"
                          onClick={() => handleSecondConfirmation(order)}
                          className="inline-flex items-center gap-1.5 h-9 text-xs px-3.5 rounded-xl border transition-all font-black shrink-0 whitespace-nowrap bg-white hover:bg-slate-100 text-slate-900 border-white/80 shadow-md hover:shadow-lg active:scale-[0.98]"
                          title="2º Confere (Somente Admin): marcar OS como Pendente de Entrega com fundo branco"
                        >
                          <ShieldCheck size={14} className="text-emerald-600" />
                          <span>2º Confere · Entrega</span>
                        </button>
                      )}

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => openDeliveryManagementModal(order, 'manage')}
                          className={`inline-flex items-center gap-1.5 h-9 text-xs px-3.5 rounded-xl border transition-all font-bold shrink-0 whitespace-nowrap shadow-xs hover:shadow-sm active:scale-[0.98] ${
                            isLightCard
                              ? "text-emerald-800 hover:text-emerald-950 bg-emerald-50 hover:bg-emerald-100 border-emerald-300"
                              : "text-emerald-300 hover:text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/30"
                          }`}
                          title="Gestão de Entrega: Previsão, Data de Chegada e Data de Retirada (Somente Admin)"
                        >
                          <PackageCheck size={14} />
                          <span>{order.status === "Entregue" ? "Baixa / Entrega" : "Gestão de Entrega"}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Barra Dedicada de Ações Rápidas da OS (Organizada e Espaçada) */}
                  <div className={`px-4 sm:px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3 ${
                    isLightCard
                      ? "bg-slate-50/60 border-slate-200"
                      : "bg-white/[0.015] border-white/5"
                  }`}>
                    {/* Grupo 1: Atendimento, Impressão & Laboratório */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      {order.clientPhone && (
                        <button
                          type="button"
                          onClick={() => handleSendWhatsApp(order)}
                          className={`h-9 px-3.5 rounded-xl transition-all border inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                            isLightCard
                              ? "bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-300"
                              : "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/25"
                          }`}
                          title="Enviar aviso para o WhatsApp do Cliente"
                        >
                          <MessageCircle size={15} />
                          <span>WhatsApp</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handlePrint(order)}
                        className={`h-9 px-3.5 rounded-xl transition-all border inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                          isLightCard
                            ? "bg-sky-50 hover:bg-sky-100 text-sky-700 border-sky-300"
                            : "bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border-sky-500/25"
                        }`}
                        title="Imprimir Ordem de Serviço Oficial"
                      >
                        <Printer size={15} />
                        <span>Imprimir OS</span>
                      </button>

                      {order.isMultiOS && (
                        <button
                          type="button"
                          onClick={() => handlePrintAllOS(order)}
                          className={`h-9 px-3.5 rounded-xl transition-all border inline-flex items-center gap-2 text-xs font-black whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                            isLightCard
                              ? "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-300"
                              : "bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border-indigo-500/40"
                          }`}
                          title={`Imprimir Todas as ${order.totalOS || 'Múltiplas'} OSs Desta Venda de Uma Só Vez`}
                        >
                          <Printer size={15} />
                          <span>Todas OSs ({order.totalOS})</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handlePrintReceipt(order)}
                        className={`h-9 px-3.5 rounded-xl transition-all border inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                          isLightCard
                            ? "bg-teal-50 hover:bg-teal-100 text-teal-700 border-teal-300"
                            : "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/25"
                        }`}
                        title="Imprimir Comprovante / Recibo da Venda ao Consumidor"
                      >
                        <Receipt size={15} />
                        <span>Recibo</span>
                      </button>

                      {order.status !== "Aguardando Confirmação" && order.status !== "Cancelada" && (
                        <>
                          <button
                            type="button"
                            onClick={() => handlePrintLab(order)}
                            className={`h-9 px-3.5 rounded-xl transition-all border inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                              isLightCard
                                ? "bg-fuchsia-50 hover:bg-fuchsia-100 text-fuchsia-700 border-fuchsia-300"
                                : "bg-fuchsia-500/10 hover:bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/25"
                            }`}
                            title="Imprimir OS de Laboratório"
                          >
                            <FlaskConical size={15} />
                            <span>OS Lab</span>
                          </button>
                          {order.isMultiOS && (
                            <button
                              type="button"
                              onClick={() => handlePrintAllLab(order)}
                              className={`h-9 px-3.5 rounded-xl transition-all border inline-flex items-center gap-2 text-xs font-black whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                                isLightCard
                                  ? "bg-purple-50 hover:bg-purple-100 text-purple-700 border-purple-300"
                                  : "bg-purple-500/20 hover:bg-purple-500/30 text-purple-300 border-purple-500/40"
                              }`}
                              title={`Imprimir Todos os Labs das ${order.totalOS} OSs vinculadas`}
                            >
                              <FlaskConical size={15} />
                              <span>Todos Labs ({order.totalOS})</span>
                            </button>
                          )}
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => openLabelModal(order)}
                        className={`h-9 px-3.5 rounded-xl transition-all border inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                          isLightCard
                            ? "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300"
                            : "bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/25"
                        }`}
                        title="Imprimir Etiqueta Térmica do Envelope Lab (50x30mm)"
                      >
                        <Tag size={15} />
                        <span>Etiqueta Lab</span>
                      </button>

                      {order.isMultiOS && (
                        <button
                          type="button"
                          onClick={() => handlePrintAllLabels(order)}
                          className={`h-9 px-3.5 rounded-xl transition-all border inline-flex items-center gap-2 text-xs font-black whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                            isLightCard
                              ? "bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-400"
                              : "bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-500/40"
                          }`}
                          title={`Imprimir Todas as Etiquetas das ${order.totalOS} OSs vinculadas`}
                        >
                          <Tag size={15} />
                          <span>Todas Etiquetas</span>
                        </button>
                      )}
                    </div>

                    {/* Grupo 2: Edição, Conferência & Administração */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setEditingOrder(order)}
                        className={`h-9 px-3.5 rounded-xl transition-all border inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                          isLightCard
                            ? "bg-pink-50 hover:bg-pink-100 text-pink-700 border-pink-300"
                            : "bg-pink-500/15 hover:bg-pink-500/25 text-pink-300 border-pink-500/30"
                        }`}
                        title="Editar Dados da OS (Número, Beneficiário, Graus, Armação, Lente, Prazos, Valores)"
                      >
                        <Edit2 size={15} />
                        <span>Editar OS</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenAuditModal(order)}
                        className={`h-9 px-3.5 rounded-xl transition-all border inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                          isLightCard
                            ? "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-300"
                            : "bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border-indigo-500/30"
                        }`}
                        title="Conferir Dados Cadastrais do Cliente, Responsável e Documentos Anexados"
                      >
                        <FileText size={15} className={isLightCard ? "text-indigo-600" : "text-indigo-400"} />
                        <span>Conferir Dados & Docs</span>
                      </button>

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleOpenAdjustmentModal(order)}
                          className={`h-9 px-3.5 rounded-xl transition-all border inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                            isLightCard
                              ? "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300"
                              : "bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30"
                          }`}
                          title="Solicitar Ajuste na OS (Semáforo Amarelo 🟡)"
                        >
                          <AlertTriangle size={15} className={isLightCard ? "text-amber-600" : "text-amber-400"} />
                          <span>Ajuste 🟡</span>
                        </button>
                      )}

                      {isAdmin && onDeleteRow && (
                        <button
                          type="button"
                          onClick={() => handleDeleteOS(order)}
                          className={`h-9 px-3 rounded-xl transition-all border inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap shadow-xs hover:shadow-md hover:-translate-y-[1px] active:scale-[0.98] ${
                            isLightCard
                              ? "bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-600 border-rose-300"
                              : "bg-rose-500/10 hover:bg-rose-500 hover:text-white text-rose-400 border-rose-500/25"
                          }`}
                          title="Excluir OS e Financeiro Vinculado (Somente Admin)"
                        >
                          <Trash2 size={15} />
                          <span className="hidden sm:inline">Excluir</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* ─── BANNER DO 2º CONFERE REALIZADO: PENDENTE DE ENTREGA (FUNDO BRANCO) ─── */}
                  {isLightCard && (
                    <div className="mx-4 sm:mx-5 my-3 p-3.5 rounded-2xl bg-slate-100 border border-slate-300 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                          <PackageCheck size={18} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                              2º Confere Realizado · Pendente de Entrega
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-white text-slate-800 border border-slate-300">
                              Fundo Branco ⚪
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            {order.segundoConferePor
                              ? `Conferido por ${order.segundoConferePor}${order.dataSegundoConfere ? ` em ${order.dataSegundoConfere}` : ''}. Aguardando retirada pelo cliente.`
                              : 'OS liberada após o 2º confere administrativo. Aguardando retirada pelo cliente.'}
                          </p>
                        </div>
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => openDeliveryManagementModal(order, 'complete')}
                          className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-95 whitespace-nowrap"
                          title="Registrar data de retirada e concluir entrega (Somente Admin)"
                        >
                          <CheckCircle2 size={15} />
                          <span>Confirmar Retirada / Entregue</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* ALERTA & AÇÕES DE CONFERÊNCIA FINANCEIRA PARA STATUS AZUL */}
                  {order.status === "Aguardando Confirmação" && (
                    <div className={`mx-4 sm:mx-5 my-3 p-4 rounded-2xl border shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-3 ${
                      isLightCard
                        ? "bg-sky-50 border-sky-300"
                        : "bg-gradient-to-r from-sky-950/70 via-slate-900 to-indigo-950/70 border-sky-500/40 shadow-lg shadow-sky-500/10"
                    }`}>
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${
                          isLightCard
                            ? "bg-sky-100 border-sky-300 text-sky-700"
                            : "bg-sky-500/20 border-sky-500/30 text-sky-400"
                        }`}>
                          <DollarSign size={22} className="animate-pulse" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-xs font-black uppercase tracking-wider ${isLightCard ? "text-sky-900" : "text-sky-300"}`}>
                              Aguardando Confirmação Financeira
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                              isLightCard
                                ? "bg-sky-100 text-sky-800 border-sky-300"
                                : "bg-sky-500/20 text-sky-300 border-sky-500/30"
                            }`}>
                              Semáforo Azul 🔵
                            </span>
                          </div>
                          <p className={`text-xs mt-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>
                            {isVendedor
                              ? "Esta OS está sob análise do setor financeiro. A montagem será liberada após a conferência."
                              : "O financeiro deve conferir o pagamento para gerar as duplicatas no sistema e liberar a montagem dos óculos."}
                          </p>
                        </div>
                      </div>

                      {!isVendedor ? (
                        <div className="flex flex-wrap items-center gap-2 self-stretch md:self-auto justify-end">
                          <button
                            type="button"
                            onClick={() => handleOpenAuditModal(order)}
                            className={`px-3 py-2 rounded-xl border font-bold text-xs transition-all flex items-center gap-1.5 ${
                              isLightCard
                                ? "bg-indigo-50 hover:bg-indigo-100 border-indigo-300 text-indigo-800"
                                : "bg-indigo-500/15 hover:bg-indigo-500/25 border-indigo-500/30 text-indigo-300"
                            }`}
                            title="Conferir Dados Cadastrais e Documentos Anexados"
                          >
                            <FileText size={15} />
                            <span>Conferir Dados & Docs</span>
                          </button>

                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleOpenAdjustmentModal(order)}
                              className={`px-3 py-2 rounded-xl border font-bold text-xs transition-all flex items-center gap-1.5 ${
                                isLightCard
                                  ? "bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-900"
                                  : "bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/40 text-amber-200"
                              }`}
                              title="Solicitar Ajuste na OS e Marcar como Pendente (Amarelo 🟡)"
                            >
                              <AlertTriangle size={15} className={isLightCard ? "text-amber-700" : "text-amber-400"} />
                              <span>Solicitar Ajuste (Amarelo 🟡)</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleRejectOS(order)}
                            className={`px-3 py-2 rounded-xl border font-bold text-xs transition-all flex items-center gap-1.5 ${
                              isLightCard
                                ? "bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-700"
                                : "bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/30 text-rose-300"
                            }`}
                            title="Recusar e cancelar OS (não gera duplicatas)"
                          >
                            <XCircle size={15} />
                            <span>Recusar OS</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setApprovalModalOrder(order)}
                            className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-sky-500 hover:from-emerald-400 hover:to-sky-400 text-white font-black text-xs shadow-lg shadow-emerald-500/20 transition-all flex items-center gap-1.5 active:scale-95"
                            title="Conferir pagamento, gerar duplicatas no financeiro e liberar montagem"
                          >
                            <ShieldCheck size={16} />
                            <span>Confirmar Pagamento & Liberar</span>
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 self-stretch md:self-auto justify-end">
                          <button
                            type="button"
                            onClick={() => handleOpenAuditModal(order)}
                            className={`px-3 py-1.5 rounded-xl border font-bold text-xs transition-all flex items-center gap-1.5 ${
                              isLightCard
                                ? "bg-indigo-50 hover:bg-indigo-100 border-indigo-300 text-indigo-800"
                                : "bg-indigo-500/15 hover:bg-indigo-500/25 border-indigo-500/30 text-indigo-300"
                            }`}
                            title="Conferir Dados Cadastrais e Documentos Anexados"
                          >
                            <FileText size={14} />
                            <span>Conferir Dados & Docs</span>
                          </button>
                          <span className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                            isLightCard
                              ? "bg-sky-100 border-sky-300 text-sky-800"
                              : "bg-sky-500/10 border-sky-500/30 text-sky-300"
                          }`}>
                            <Clock size={14} className={isLightCard ? "text-sky-700" : "text-sky-400"} />
                            Aguardando liberação do Financeiro
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ─── BANNER DE PENDÊNCIA DE AJUSTE (AMARELO 🟡) ─── */}
                  {(order.status === "Pendente de Correção" || order.motivoAjuste) && (
                    <div className={`mx-4 sm:mx-5 my-3 p-4 rounded-2xl border shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-3 ${
                      isLightCard
                        ? "bg-amber-50 border-amber-300"
                        : "bg-gradient-to-r from-amber-950/70 via-slate-900 to-yellow-950/70 border-amber-500/40 shadow-lg shadow-amber-500/10"
                    }`}>
                      <div className="flex items-start gap-3">
                        <div className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 mt-0.5 ${
                          isLightCard
                            ? "bg-amber-100 border-amber-300 text-amber-700"
                            : "bg-amber-500/20 border-amber-500/30 text-amber-400"
                        }`}>
                          <AlertTriangle size={22} className="animate-pulse" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-xs font-black uppercase tracking-wider ${isLightCard ? "text-amber-900" : "text-amber-300"}`}>
                              Pendente de Correção / Ajuste Necessário
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                              isLightCard
                                ? "bg-amber-100 text-amber-900 border-amber-400"
                                : "bg-amber-500/20 text-amber-300 border-amber-500/40"
                            }`}>
                              Semáforo Amarelo 🟡
                            </span>
                            {order.ajustadoPor && (
                              <span className={`text-[10px] font-bold ${isLightCard ? "text-amber-800" : "text-amber-400/80"}`}>
                                por {order.ajustadoPor}
                              </span>
                            )}
                          </div>
                          {order.itensAjuste && order.itensAjuste.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-1.5">
                              {order.itensAjuste.map((item, idx) => (
                                <span key={idx} className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                                  isLightCard
                                    ? "bg-amber-100 border-amber-300 text-amber-900"
                                    : "bg-amber-500/20 border-amber-400/30 text-amber-200"
                                }`}>
                                  {item}
                                </span>
                              ))}
                            </div>
                          )}
                          {order.motivoAjuste && (
                            <p className={`mt-1.5 font-mono text-xs italic px-2.5 py-1 rounded-lg border ${
                              isLightCard
                                ? "text-slate-800 bg-white border-amber-200"
                                : "text-slate-300 bg-black/30 border-white/5"
                            }`}>
                              "{order.motivoAjuste}"
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 self-stretch md:self-auto justify-end">
                        <button
                          type="button"
                          onClick={() => handleOpenAuditModal(order)}
                          className={`px-3 py-2 rounded-xl border font-bold text-xs transition-all flex items-center gap-1.5 ${
                            isLightCard
                              ? "bg-indigo-50 hover:bg-indigo-100 border-indigo-300 text-indigo-800"
                              : "bg-indigo-500/15 hover:bg-indigo-500/25 border-indigo-500/30 text-indigo-300"
                          }`}
                          title="Conferir Dados Cadastrais e Documentos Anexados"
                        >
                          <FileText size={15} />
                          <span>Conferir Dados & Docs</span>
                        </button>

                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenAdjustmentModal(order)}
                              className={`px-3 py-2 rounded-xl border font-bold text-xs transition-all flex items-center gap-1.5 ${
                                isLightCard
                                  ? "bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-900"
                                  : "bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/40 text-amber-200"
                              }`}
                              title="Editar ou Adicionar Ajustes nesta OS"
                            >
                              <Edit2 size={14} />
                              <span>Editar Ajuste</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setApprovalModalOrder(order)}
                              className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-sky-500 hover:from-emerald-400 hover:to-sky-400 text-white font-black text-xs shadow-lg shadow-emerald-500/20 transition-all flex items-center gap-1.5 active:scale-95"
                              title="Aprovar e liberar montagem após regularização"
                            >
                              <ShieldCheck size={16} />
                              <span>Aprovar & Liberar</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* ─── BANNER DE OS AJUSTADA / EDITADA (ROXO 🟣) ─── */}
                  {(order.status === "Ajustada / Editada" || order.corSemaforo === "Roxo") && (
                    <div className={`mx-4 sm:mx-5 my-3 p-4 rounded-2xl border shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-3 ${
                      isLightCard
                        ? "bg-purple-50 border-purple-300"
                        : "bg-gradient-to-r from-purple-950/70 via-slate-900 to-fuchsia-950/70 border-purple-500/50 shadow-lg shadow-purple-500/15"
                    }`}>
                      <div className="flex items-start gap-3">
                        <div className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 mt-0.5 ${
                          isLightCard
                            ? "bg-purple-100 border-purple-300 text-purple-700"
                            : "bg-purple-500/20 border-purple-500/40 text-purple-300"
                        }`}>
                          <CheckCircle2 size={22} className="animate-pulse" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-xs font-black uppercase tracking-wider ${isLightCard ? "text-purple-900" : "text-purple-200"}`}>
                              OS Ajustada / Editada pelo Atendente
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                              isLightCard
                                ? "bg-purple-100 text-purple-900 border-purple-300"
                                : "bg-purple-500/25 text-purple-200 border-purple-500/40 shadow-[0_0_10px_rgba(168,85,247,0.3)]"
                            }`}>
                              Semáforo Roxo 🟣
                            </span>
                            {order.ajustadoPorUsuario && (
                              <span className={`text-[10px] font-bold ${isLightCard ? "text-purple-700" : "text-purple-300/80"}`}>
                                por {order.ajustadoPorUsuario}
                              </span>
                            )}
                            {order.dataAjusteRealizado && (
                              <span className={`text-[10px] font-mono ${isLightCard ? "text-purple-600" : "text-purple-400/80"}`}>
                                em {order.dataAjusteRealizado}
                              </span>
                            )}
                          </div>
                          <p className={`text-xs mt-1 ${isLightCard ? "text-slate-700" : "text-purple-100/90"}`}>
                            {isVendedor
                              ? "As correções e dados da OS foram atualizados. Aguardando reanálise e liberação da administração/financeiro."
                              : "Esta OS foi editada e ajustada pela equipe. Os dados estão regularizados para conferência e liberação para o laboratório."}
                          </p>
                          {order.motivoAjusteAnterior && (
                            <p className={`mt-1.5 font-mono text-[11px] italic px-2.5 py-1 rounded-lg border ${
                              isLightCard
                                ? "text-slate-700 bg-white border-purple-200"
                                : "text-slate-300 bg-black/30 border-purple-500/20"
                            }`}>
                              <span className={`font-bold not-italic ${isLightCard ? "text-amber-700" : "text-amber-300/90"}`}>Ajuste Solicitado Anteriormente:</span> "{order.motivoAjusteAnterior}"
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 self-stretch md:self-auto justify-end">
                        <button
                          type="button"
                          onClick={() => handleOpenAuditModal(order)}
                          className={`px-3 py-2 rounded-xl border font-bold text-xs transition-all flex items-center gap-1.5 ${
                            isLightCard
                              ? "bg-indigo-50 hover:bg-indigo-100 border-indigo-300 text-indigo-800"
                              : "bg-indigo-500/15 hover:bg-indigo-500/25 border-indigo-500/30 text-indigo-300"
                          }`}
                          title="Conferir Dados Cadastrais e Documentos Anexados"
                        >
                          <FileText size={15} />
                          <span>Conferir Dados & Docs</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditingOrder(order)}
                          className={`px-3 py-2 rounded-xl border font-bold text-xs transition-all flex items-center gap-1.5 ${
                            isLightCard
                              ? "bg-purple-100 hover:bg-purple-200 border-purple-300 text-purple-900"
                              : "bg-purple-500/20 hover:bg-purple-500/30 border-purple-500/40 text-purple-200"
                          }`}
                          title="Abrir novamente para editar"
                        >
                          <Edit2 size={14} />
                          <span>Editar Novamente</span>
                        </button>

                        {!isVendedor && (
                          <button
                            type="button"
                            onClick={() => setApprovalModalOrder(order)}
                            className="px-4 py-2 rounded-xl bg-gradient-to-r from-purple-500 via-fuchsia-500 to-emerald-500 hover:from-purple-400 hover:to-emerald-400 text-white font-black text-xs shadow-lg shadow-purple-500/25 transition-all flex items-center gap-1.5 active:scale-95"
                            title="Aprovar os ajustes realizados, gerar duplicatas no financeiro e liberar montagem"
                          >
                            <ShieldCheck size={16} />
                            <span>Aprovar Ajuste & Liberar</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* ─── INFORMAÇÕES APARECENDO ABAIXO (GRID ESTRUTURADO) ─── */}
                  {!isCollapsed && (
                    <div className={`p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 animate-in fade-in duration-150 ${
                      isLightCard ? "bg-white" : "bg-black/20"
                    }`}>
                      
                      {/* Bloco 1: Armação & Lente (Produto) */}
                      <div className={`rounded-2xl p-4 space-y-2.5 border ${
                        isLightCard ? "bg-slate-50/80 border-slate-200" : "bg-white/[0.02] border-white/5"
                      }`}>
                        <div className={`flex items-center gap-2 text-xs font-black uppercase tracking-wider border-b pb-2 ${
                          isLightCard ? "text-pink-700 border-slate-200" : "text-pink-400 border-white/5"
                        }`}>
                          <Glasses size={16} />
                          <span>Armação & Lente</span>
                        </div>
                        <div className="space-y-2 text-xs">
                          <div>
                            <span className={`text-[10px] font-black uppercase tracking-wider block mb-0.5 ${isLightCard ? "text-amber-700" : "text-amber-400"}`}>
                              Armação
                            </span>
                            <p className={`font-bold leading-snug ${isLightCard ? "text-slate-900" : "text-white"}`}>
                              {order.armacao || "Armação própria do cliente"}
                            </p>
                            {(order.referenciaSku || order.cor) && (
                              <p className={`text-[10px] font-mono mt-0.5 ${isLightCard ? "text-amber-800" : "text-amber-300/80"}`}>
                                {[order.referenciaSku ? `Ref/SKU: ${order.referenciaSku}` : '', order.cor ? `Cor: ${order.cor}` : ''].filter(Boolean).join(' | ')}
                              </p>
                            )}
                          </div>
                          <div>
                            <span className={`text-[10px] font-black uppercase tracking-wider block mb-0.5 ${isLightCard ? "text-indigo-700" : "text-indigo-400"}`}>
                              Lente
                            </span>
                            <p className={`font-bold leading-snug ${isLightCard ? "text-indigo-950" : "text-indigo-200"}`}>
                              {order.lente || (!order.armacao ? order.product : "") || "Não informada"}
                            </p>
                            {(order.material || order.tratamento) && (
                              <p className={`text-[10px] mt-0.5 ${isLightCard ? "text-indigo-700" : "text-indigo-300/80"}`}>
                                {[order.material ? `Material: ${order.material}` : '', order.tratamento ? `Tratamento: ${order.tratamento}` : ''].filter(Boolean).join(' | ')}
                              </p>
                            )}
                          </div>
                          {order.detalhes && (
                            <div className={`pt-1.5 border-t ${isLightCard ? "border-slate-200" : "border-white/5"}`}>
                              <span className={`text-[9.5px] font-black uppercase tracking-wider block mb-0.5 ${isLightCard ? "text-slate-500" : "text-slate-400"}`}>
                                Descrição / Detalhes:
                              </span>
                              <p className={`text-[11px] p-1.5 rounded-lg border leading-snug ${
                                isLightCard ? "text-slate-700 bg-white border-slate-200" : "text-slate-300 bg-white/[0.02] border-white/5"
                              }`}>
                                {order.detalhes}
                              </p>
                            </div>
                          )}
                          {Array.isArray(order.itens) && order.itens.length > 0 && (
                            <div className={`pt-1.5 border-t space-y-1 ${isLightCard ? "border-slate-200" : "border-white/5"}`}>
                              <span className={`text-[9.5px] font-black uppercase tracking-wider block mb-0.5 ${isLightCard ? "text-emerald-700" : "text-emerald-400"}`}>
                                Itens Vinculados ({order.itens.length}):
                              </span>
                              {order.itens.map((it, idx) => (
                                <div key={idx} className={`text-[10.5px] ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>
                                  • <strong className={isLightCard ? "text-slate-900" : "text-white"}>{it.qtd || it.quantidade || 1}x {it.nome || it.produto || it.PRODUTO}</strong>
                                  {(it.detalhes || it.descricao) && (
                                    <span className={`italic block text-[9.5px] pl-2 ${isLightCard ? "text-slate-500" : "text-slate-400"}`}>
                                      {it.detalhes || it.descricao}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                          {order.laboratorio && (
                            <div>
                              <span className={`text-[10px] font-black uppercase tracking-wider block mb-0.5 ${isLightCard ? "text-cyan-700" : "text-cyan-400"}`}>
                                Laboratório Óptico
                              </span>
                              <p className={`font-medium ${isLightCard ? "text-cyan-900" : "text-cyan-300"}`}>
                                {order.laboratorio}
                              </p>
                            </div>
                          )}
                          {order.medico && (
                            <div>
                              <span className={`text-[10px] font-bold block mb-0.5 ${isLightCard ? "text-slate-500" : "text-slate-500"}`}>
                                Médico / Optometrista
                              </span>
                              <p className={isLightCard ? "text-slate-800" : "text-slate-300"}>
                                {order.medico}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bloco 2: Prescrição Óptica & Dioptrias */}
                      <div className={`rounded-2xl p-4 space-y-2.5 border ${
                        isLightCard ? "bg-slate-50/80 border-slate-200" : "bg-white/[0.02] border-white/5"
                      }`}>
                        <div className={`flex items-center justify-between text-xs font-black uppercase tracking-wider border-b pb-2 ${
                          isLightCard ? "text-cyan-700 border-slate-200" : "text-cyan-400 border-white/5"
                        }`}>
                          <div className="flex items-center gap-2">
                            <Eye size={16} />
                            <span>Prescrição Óptica</span>
                          </div>
                          {order.adicao && (
                            <span className={`text-[10px] border px-2 py-0.5 rounded font-mono font-bold ${
                              isLightCard ? "bg-cyan-50 text-cyan-800 border-cyan-300" : "bg-cyan-500/10 text-cyan-300 border-cyan-500/30"
                            }`}>
                              Adição: +{order.adicao}
                            </span>
                          )}
                        </div>

                        {hasDetailedDioptria ? (
                          <div className="space-y-2">
                            <div className="overflow-x-auto">
                              <table className="w-full text-center text-[10.5px] font-mono border-collapse">
                                <thead>
                                  <tr className={`text-[8.5px] uppercase tracking-wider ${
                                    isLightCard ? "text-slate-600 bg-slate-200/70" : "text-slate-400 bg-white/5"
                                  }`}>
                                    <th className="py-1 px-1 text-left">Longe</th>
                                    <th className="py-1 px-0.5">Esf</th>
                                    <th className="py-1 px-0.5">Cil</th>
                                    <th className="py-1 px-0.5">Eixo</th>
                                    <th className="py-1 px-0.5">DNP</th>
                                    <th className="py-1 px-0.5">Alt</th>
                                    {(order.odDp || order.oeDp) && <th className="py-1 px-0.5">DP</th>}
                                    {(order.odOpa || order.oeOpa) && <th className="py-1 px-0.5">OPA</th>}
                                  </tr>
                                </thead>
                                <tbody className={`divide-y ${isLightCard ? "divide-slate-200" : "divide-white/5"}`}>
                                  <tr className={isLightCard ? "hover:bg-slate-100/80" : "hover:bg-white/[0.02]"}>
                                    <td className={`py-1 px-1 text-left font-bold ${isLightCard ? "text-cyan-700" : "text-cyan-300"}`}>OD</td>
                                    <td className={`py-1 px-0.5 font-bold ${isLightCard ? "text-slate-900" : "text-white"}`}>{order.odEsf || '—'}</td>
                                    <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.odCil || '—'}</td>
                                    <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.odEixo ? `${order.odEixo}°` : '—'}</td>
                                    <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.odDnp || '—'}</td>
                                    <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.odAlt || '—'}</td>
                                    {(order.odDp || order.oeDp) && <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.odDp || '—'}</td>}
                                    {(order.odOpa || order.oeOpa) && <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.odOpa || '—'}</td>}
                                  </tr>
                                  <tr className={isLightCard ? "hover:bg-slate-100/80" : "hover:bg-white/[0.02]"}>
                                    <td className={`py-1 px-1 text-left font-bold ${isLightCard ? "text-cyan-700" : "text-cyan-300"}`}>OE</td>
                                    <td className={`py-1 px-0.5 font-bold ${isLightCard ? "text-slate-900" : "text-white"}`}>{order.oeEsf || '—'}</td>
                                    <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.oeCil || '—'}</td>
                                    <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.oeEixo ? `${order.oeEixo}°` : '—'}</td>
                                    <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.oeDnp || '—'}</td>
                                    <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.oeAlt || '—'}</td>
                                    {(order.odDp || order.oeDp) && <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.oeDp || '—'}</td>}
                                    {(order.odOpa || order.oeOpa) && <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.oeOpa || '—'}</td>}
                                  </tr>
                                </tbody>
                              </table>
                            </div>

                            {hasPertoDioptria && (
                              <div className={`overflow-x-auto pt-1 border-t ${isLightCard ? "border-slate-200" : "border-white/5"}`}>
                                <table className="w-full text-center text-[10.5px] font-mono border-collapse">
                                  <thead>
                                    <tr className={`text-[8.5px] uppercase tracking-wider ${
                                      isLightCard ? "text-amber-800 bg-amber-100" : "text-amber-300/80 bg-amber-500/10"
                                    }`}>
                                      <th className="py-1 px-1 text-left">Perto</th>
                                      <th className="py-1 px-0.5">Esf</th>
                                      <th className="py-1 px-0.5">Cil</th>
                                      <th className="py-1 px-0.5">Eixo</th>
                                      <th className="py-1 px-0.5">DNP</th>
                                      <th className="py-1 px-0.5">Alt</th>
                                    </tr>
                                  </thead>
                                  <tbody className={`divide-y ${isLightCard ? "divide-slate-200" : "divide-white/5"}`}>
                                    <tr>
                                      <td className={`py-1 px-1 text-left font-bold ${isLightCard ? "text-amber-700" : "text-amber-300"}`}>OD</td>
                                      <td className={`py-1 px-0.5 font-bold ${isLightCard ? "text-slate-900" : "text-white"}`}>{order.odPertoEsf || '—'}</td>
                                      <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.odPertoCil || '—'}</td>
                                      <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.odPertoEixo ? `${order.odPertoEixo}°` : '—'}</td>
                                      <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.odPertoDnp || '—'}</td>
                                      <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.odPertoAlt || '—'}</td>
                                    </tr>
                                    <tr>
                                      <td className={`py-1 px-1 text-left font-bold ${isLightCard ? "text-amber-700" : "text-amber-300"}`}>OE</td>
                                      <td className={`py-1 px-0.5 font-bold ${isLightCard ? "text-slate-900" : "text-white"}`}>{order.oePertoEsf || '—'}</td>
                                      <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.oePertoCil || '—'}</td>
                                      <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.oePertoEixo ? `${order.oePertoEixo}°` : '—'}</td>
                                      <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.oePertoDnp || '—'}</td>
                                      <td className={`py-1 px-0.5 ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>{order.oePertoAlt || '—'}</td>
                                    </tr>
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        ) : order.dioptria ? (
                          <div className={`p-3 border rounded-xl text-xs font-mono space-y-1 ${
                            isLightCard ? "bg-white border-slate-200 text-cyan-800" : "bg-black/40 border-white/5 text-cyan-200"
                          }`}>
                            <span className="text-[9px] font-black uppercase tracking-wider text-slate-500 block">Dioptria Consolidada:</span>
                            <p className="font-bold">{order.dioptria}</p>
                          </div>
                        ) : (
                          <div className={`p-3 border rounded-xl text-xs italic ${
                            isLightCard ? "bg-white border-slate-200 text-slate-500" : "bg-white/[0.02] border-white/5 text-slate-400"
                          }`}>
                            Sem prescrição detalhada anexada nesta OS
                          </div>
                        )}
                        {hasFrameMeasures && (
                          <div className={`pt-1.5 border-t text-[10px] font-mono flex flex-wrap gap-1.5 ${
                            isLightCard ? "border-slate-200 text-sky-800" : "border-white/5 text-sky-300/90"
                          }`}>
                            {order.ponteAro && <span className={`px-1.5 py-0.5 rounded border ${isLightCard ? "bg-sky-50 border-sky-200" : "bg-sky-500/10 border-sky-500/20"}`}>Ponte+Aro: {order.ponteAro}</span>}
                            {order.diagonalMaior && <span className={`px-1.5 py-0.5 rounded border ${isLightCard ? "bg-sky-50 border-sky-200" : "bg-sky-500/10 border-sky-500/20"}`}>Diag: {order.diagonalMaior}</span>}
                            {order.alturaVertical && <span className={`px-1.5 py-0.5 rounded border ${isLightCard ? "bg-sky-50 border-sky-200" : "bg-sky-500/10 border-sky-500/20"}`}>Alt.V: {order.alturaVertical}</span>}
                            {order.ponte && <span className={`px-1.5 py-0.5 rounded border ${isLightCard ? "bg-sky-50 border-sky-200" : "bg-sky-500/10 border-sky-500/20"}`}>Ponte: {order.ponte}</span>}
                            {order.aro && <span className={`px-1.5 py-0.5 rounded border ${isLightCard ? "bg-sky-50 border-sky-200" : "bg-sky-500/10 border-sky-500/20"}`}>Aro: {order.aro}</span>}
                          </div>
                        )}
                        {order.fotoReceita && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => setAuditImagePreview({ title: `Receita Médica - OS #${order.osNumber}`, url: order.fotoReceita })}
                              className={`w-full px-2.5 py-1.5 rounded-xl border text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all ${
                                isLightCard
                                  ? "bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-800"
                                  : "bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/30 text-amber-300"
                              }`}
                            >
                              <Eye size={12} /> Ver Receita Médica Anexada
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Bloco 3: Datas & Prazos (Gestão de Entrega) */}
                      <div className={`rounded-2xl p-4 space-y-2.5 border ${
                        isLightCard ? "bg-slate-50/80 border-slate-200" : "bg-white/[0.02] border-white/5"
                      }`}>
                        <div className={`flex items-center justify-between gap-2 text-xs font-black uppercase tracking-wider border-b pb-2 ${
                          isLightCard ? "text-amber-700 border-slate-200" : "text-amber-400 border-white/5"
                        }`}>
                          <div className="flex items-center gap-2">
                            <Calendar size={16} />
                            <span>Datas & Prazos</span>
                          </div>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => openDeliveryManagementModal(order, 'manage')}
                              className={`text-[10px] font-black px-2 py-1 rounded-lg border flex items-center gap-1 transition-all normal-case tracking-normal ${
                                isLightCard
                                  ? "bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-300"
                                  : "bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30"
                              }`}
                              title="Gerenciar Previsão, Data de Chegada e Data de Retirada (Somente Admin)"
                            >
                              <PackageCheck size={12} />
                              <span>Gestão de Entrega</span>
                            </button>
                          )}
                        </div>
                        <div className="space-y-2 text-xs">
                          <div className={`flex justify-between items-center py-0.5 border-b ${isLightCard ? "border-slate-200" : "border-white/5"}`}>
                            <span className={isLightCard ? "text-slate-600" : "text-slate-400"}>Data da Venda:</span>
                            <span className={`font-bold ${isLightCard ? "text-slate-900" : "text-white"}`}>{formatDate(order.dtVenda)}</span>
                          </div>
                          <div className={`flex justify-between items-center py-0.5 border-b ${isLightCard ? "border-slate-200" : "border-white/5"}`}>
                            <span className={isLightCard ? "text-slate-600" : "text-slate-400"}>Previsão de Entrega:</span>
                            <span className={order.isDelayed ? (isLightCard ? "text-rose-600 font-black" : "text-rose-400 font-black") : (isLightCard ? "text-amber-700 font-bold" : "text-amber-300 font-bold")}>
                              {formatDate(order.dtEntrega)}
                            </span>
                          </div>
                          <div className={`flex justify-between items-center py-0.5 border-b ${isLightCard ? "border-slate-200" : "border-white/5"}`}>
                            <span className={isLightCard ? "text-slate-600" : "text-slate-400"}>Data de Chegada:</span>
                            <span className={order.dtChegada ? (isLightCard ? "text-cyan-700 font-bold" : "text-cyan-300 font-bold") : (isLightCard ? "text-slate-400 font-medium" : "text-slate-500")}>
                              {formatDate(order.dtChegada)}
                            </span>
                          </div>
                          <div className={`flex justify-between items-center py-0.5 border-b ${isLightCard ? "border-slate-200" : "border-white/5"}`}>
                            <span className={isLightCard ? "text-slate-600" : "text-slate-400"}>Data de Retirada:</span>
                            <span className={(order.dtRetirada || order.status === "Entregue") ? (isLightCard ? "text-emerald-700 font-black" : "text-emerald-400 font-bold") : (isLightCard ? "text-slate-400 font-medium" : "text-slate-500")}>
                              {formatDate(order.dtRetirada || (order.status === "Entregue" ? (order.dtEntregaReal || order.dtEntrega) : ""))}
                            </span>
                          </div>
                          {order.quemRetirou && (
                            <div className={`py-0.5 border-b text-[11px] ${isLightCard ? "border-slate-200 text-slate-700" : "border-white/5 text-slate-300"}`}>
                              <span className={isLightCard ? "text-slate-500 font-bold" : "text-slate-500"}>Retirado por:</span> {order.quemRetirou}
                            </div>
                          )}
                          {order.observacoes && (
                            <div className={`pt-1 text-[11px] p-2 rounded-lg border ${
                              isLightCard ? "text-slate-700 bg-white border-slate-200" : "text-slate-200 bg-white/[0.03] border-white/10"
                            }`}>
                              <span className={`text-[9px] font-black uppercase tracking-wider block mb-0.5 ${isLightCard ? "text-slate-500" : "text-slate-400"}`}>Observações da OS:</span>
                              <p className="leading-snug">{order.observacoes}</p>
                            </div>
                          )}
                          {order.obsEntrega && (
                            <div className={`pt-1 text-[11px] italic p-2 rounded-lg border ${
                              isLightCard ? "text-slate-600 bg-white border-slate-200" : "text-slate-300 bg-white/[0.02] border-white/5"
                            }`}>
                              "{order.obsEntrega}"
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bloco 4: Financeiro & Pagamento */}
                      <div className={`rounded-2xl p-4 space-y-2.5 border ${
                        isLightCard ? "bg-slate-50/80 border-slate-200" : "bg-white/[0.02] border-white/5"
                      }`}>
                        <div className={`flex items-center justify-between text-xs font-black uppercase tracking-wider border-b pb-2 ${
                          isLightCard ? "text-emerald-700 border-slate-200" : "text-emerald-400 border-white/5"
                        }`}>
                          <div className="flex items-center gap-2">
                            <CreditCard size={16} />
                            <span>Financeiro</span>
                          </div>
                          <span className={`text-base font-black ${isLightCard ? "text-slate-900" : "text-white"}`}>
                            R$ {formatMoney(order.valorTotal)}
                          </span>
                        </div>
                        <div className="space-y-2 text-xs">
                          {(order.isCortesia || orderDescontoVal > 0) && (
                            <div className={`p-2 rounded-xl border space-y-1 ${
                              isLightCard ? "bg-pink-50 border-pink-200" : "bg-pink-500/10 border-pink-500/30"
                            }`}>
                              {orderSubtotalVal > 0 && (
                                <div className={`flex justify-between items-center text-[10.5px] ${isLightCard ? "text-slate-700" : "text-slate-300"}`}>
                                  <span>Subtotal Bruto:</span>
                                  <span className="font-mono font-bold">R$ {formatMoney(orderSubtotalVal)}</span>
                                </div>
                              )}
                              <div className="flex justify-between items-center text-[11px]">
                                <span className={`font-black ${isLightCard ? "text-pink-700" : "text-pink-300"}`}>
                                  {order.isCortesia
                                    ? '🎁 Cortesia (100%):'
                                    : `🏷️ Desconto${orderDescontoPct > 0 ? ` (${orderDescontoPct}%)` : ''}:`}
                                </span>
                                <span className={`font-mono font-black ${isLightCard ? "text-pink-800" : "text-pink-200"}`}>
                                  -R$ {formatMoney(order.isCortesia ? (orderDescontoVal || orderSubtotalVal) : orderDescontoVal)}
                                </span>
                              </div>
                            </div>
                          )}
                          <div className={`flex justify-between items-center py-0.5 border-b gap-2 ${isLightCard ? "border-slate-200" : "border-white/5"}`}>
                            <span className={isLightCard ? "text-slate-600" : "text-slate-400"}>Sinal / Entrada:</span>
                            <div className="text-right flex items-center gap-1.5 flex-wrap justify-end">
                              <span className={`font-bold ${isLightCard ? "text-emerald-700" : "text-emerald-400"}`}>R$ {formatMoney(order.valorEntrada)}</span>
                              {order.formaEntrada && parseCurrency(order.valorEntrada) > 0 && (
                                <span className={`text-[9.5px] font-black uppercase px-1.5 py-0.5 rounded border ${
                                  isLightCard ? "bg-emerald-50 text-emerald-800 border-emerald-300" : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                }`}>
                                  {order.formaEntrada}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className={`flex justify-between items-center py-0.5 border-b gap-2 ${isLightCard ? "border-slate-200" : "border-white/5"}`}>
                            <span className={isLightCard ? "text-slate-600" : "text-slate-400"}>Saldo Restante:</span>
                            {parseCurrency(order.restante) > 0 ? (
                              <div className="text-right flex items-center gap-1.5 flex-wrap justify-end">
                                <span className={`font-black ${isLightCard ? "text-rose-600" : "text-rose-400"}`}>R$ {formatMoney(order.restante)}</span>
                                {order.formaRestante && (
                                  <span className={`text-[9.5px] font-black uppercase px-1.5 py-0.5 rounded border ${
                                    isLightCard ? "bg-amber-50 text-amber-800 border-amber-300" : "bg-amber-500/15 text-amber-300 border-amber-500/30"
                                  }`}>
                                    {order.formaRestante}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className={`font-bold px-2 py-0.5 rounded border text-[10px] ${
                                isLightCard ? "text-emerald-700 bg-emerald-50 border-emerald-300" : "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                              }`}>
                                ✓ 100% Quitado
                              </span>
                            )}
                          </div>
                          {order.voucher && (
                            <div className={`flex justify-between items-center py-1 border-b px-2 rounded-lg ${
                              isLightCard ? "border-emerald-200 bg-emerald-50" : "border-white/5 bg-emerald-500/10"
                            }`}>
                              <span className={`font-bold flex items-center gap-1 text-[11px] ${isLightCard ? "text-emerald-800" : "text-emerald-400"}`}>🎟️ Voucher: {order.voucher}</span>
                              <span className={`font-black text-xs ${isLightCard ? "text-emerald-700" : "text-emerald-300"}`}>
                                {parseCurrency(order.descontoVoucher) > 0 ? `-R$ ${formatMoney(order.descontoVoucher)}` : 'Aplicado'}
                              </span>
                            </div>
                          )}
                          {order.formasPagamentoLimpa && (
                            <div className="pt-1">
                              <span className={`text-[10px] font-black uppercase tracking-wider block mb-1 ${isLightCard ? "text-slate-500" : "text-slate-400"}`}>
                                Forma de Pagamento:
                              </span>
                              <p className={`text-[11px] p-2 rounded-xl border whitespace-pre-wrap leading-tight font-mono font-bold ${
                                isLightCard ? "text-slate-800 bg-white border-slate-200" : "text-slate-200 bg-black/40 border-white/5"
                              }`}>
                                {order.formasPagamentoLimpa}
                              </p>
                            </div>
                          )}
                          {(order.boletoTitularTipo || order.raw?.BOLETO_TITULAR_TIPO) && (
                            <div className={`mt-2 p-2 rounded-xl border flex items-center justify-between text-xs ${
                              isLightCard ? "bg-indigo-50 border-indigo-200" : "bg-indigo-950/40 border-indigo-500/30"
                            }`}>
                              <span className={`text-[10px] font-black uppercase flex items-center gap-1.5 ${isLightCard ? "text-indigo-800" : "text-indigo-300"}`}>
                                <Users size={12} className={isLightCard ? "text-amber-600" : "text-amber-400"} />
                                Titular Boleto:
                              </span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                (order.boletoTitularTipo || order.raw?.BOLETO_TITULAR_TIPO) === 'responsavel'
                                  ? (isLightCard ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-amber-500/20 text-amber-300 border-amber-500/30')
                                  : (isLightCard ? 'bg-emerald-100 text-emerald-900 border-emerald-300' : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30')
                              }`}>
                                {(order.boletoTitularTipo || order.raw?.BOLETO_TITULAR_TIPO) === 'responsavel'
                                  ? `🛡️ Responsável (${order.boletoPagadorNome || order.raw?.BOLETO_PAGADOR_NOME || 'Responsável'})`
                                  : `👤 Cliente (${order.boletoPagadorNome || order.raw?.BOLETO_PAGADOR_NOME || order.clientName})`}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bloco 5: Redes Sociais & Contato Direto do Cliente na Gestão de OS (Igual à Aba de Clientes) */}
                      <div className={`md:col-span-2 xl:col-span-4 rounded-2xl p-4 space-y-3 border ${
                        isLightCard ? "bg-slate-50/80 border-slate-200" : "bg-white/[0.02] border-white/5"
                      }`}>
                        <div className={`flex items-center justify-between border-b pb-2 ${isLightCard ? "border-slate-200" : "border-white/5"}`}>
                          <div className={`flex items-center gap-2 text-xs font-black uppercase tracking-wider ${isLightCard ? "text-pink-700" : "text-pink-400"}`}>
                            <InstagramIcon size={16} className={isLightCard ? "text-pink-600" : "text-pink-400"} />
                            <span>Redes Sociais & Contato Direto do Cliente</span>
                          </div>
                          <span className={`text-[10px] uppercase font-bold ${isLightCard ? "text-slate-500" : "text-slate-400"}`}>
                            Mesmas informações da aba de Clientes
                          </span>
                        </div>
                        <SocialMediaButtons
                          client={{
                            'Nome Completo': order.clientName,
                            'Instagram': order.instagram,
                            'Facebook': order.facebook,
                            'TikTok': order.tiktok,
                            'WhatsApp': order.clientPhone
                          }}
                          variant="cards"
                          theme={isLightCard ? 'light' : 'dark'}
                          onEditSocial={() => setEditingOrder(order)}
                        />
                        {(order.responsavelInstagram || order.responsavelFacebook || order.responsavelTiktok || (order.responsavelNome && order.responsavelNome !== 'S/RESPONSAVEL')) && (
                          <div className={`pt-2 border-t space-y-1.5 ${isLightCard ? "border-slate-200" : "border-white/5"}`}>
                            <span className={`text-[10px] font-bold uppercase block ${isLightCard ? "text-amber-700" : "text-amber-400"}`}>
                              Redes Sociais do Responsável Legal / Financeiro:
                            </span>
                            <SocialMediaButtons
                              client={{
                                'Nome Completo': order.responsavelNome,
                                'Instagram': order.responsavelInstagram,
                                'Facebook': order.responsavelFacebook,
                                'TikTok': order.responsavelTiktok,
                                'WhatsApp': order.responsavelCpf || ''
                              }}
                              variant="pills"
                              theme={isLightCard ? 'light' : 'dark'}
                              onEditSocial={() => setEditingOrder(order)}
                            />
                          </div>
                        )}
                      </div>

                    </div>
                  )}

                </div>
              );
            })}
          </div>
        ) : (
          /* ─── MODO TABELA: COM SUB-LINHA EXPANSÍVEL (INFORMAÇÕES ABAIXO) ─── */
          <div className="glass-card overflow-hidden rounded-2xl border border-white/5 shadow-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="bg-white/5 border-b border-white/5 text-[10px] font-black uppercase tracking-widest text-slate-400">
                    <th className="px-5 py-4 whitespace-nowrap">Nº OS & Unidade</th>
                    <th className="px-5 py-4 whitespace-nowrap">Cliente & Contato</th>
                    <th className="px-5 py-4 whitespace-nowrap">Armação, Lente & Óptica</th>
                    <th className="px-5 py-4 whitespace-nowrap">Datas (Venda / Chegada / Retirada)</th>
                    <th className="px-5 py-4 whitespace-nowrap">Financeiro</th>
                    <th className="px-5 py-4 whitespace-nowrap">Status da Produção</th>
                    <th className="px-5 py-4 text-right whitespace-nowrap">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredOrders.map(order => {
                    const statusConf = OS_STATUS_CONFIG[order.status] || OS_STATUS_CONFIG["No Laboratório"];
                    const isCollapsed = Boolean(collapsedOrders[order.id]);
                    const hasDetailedDioptria = Boolean(
                      order.odEsf || order.odCil || order.odEixo || 
                      order.oeEsf || order.oeCil || order.oeEixo || 
                      order.adicao
                    );
                    const isLightRow = isOSPendingDelivery(order);

                    return (
                      <React.Fragment key={order.id}>
                        <tr className={`transition-colors group ${
                          isLightRow
                            ? "bg-white text-slate-900 hover:bg-slate-50 border-b border-slate-200"
                            : "hover:bg-white/[0.03]"
                        }`}>
                          
                          {/* Nº OS e Loja */}
                          <td className="px-5 py-4 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => toggleCollapse(order.id)}
                                className="p-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white"
                                title={isCollapsed ? "Ver informações abaixo" : "Recolher informações"}
                              >
                                {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                              </button>
                              <span className="font-mono font-black text-base text-pink-400">
                                {String(order.osNumber).startsWith('#') ? order.osNumber : `#${order.osNumber}`}
                              </span>
                              <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-white/5 text-slate-300 border border-white/10">
                                {order.unit}
                              </span>
                            </div>
                            {order.isMultiOS && (
                              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                <span 
                                  className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1"
                                  title={`Venda com Múltiplas OS (${order.osIndex}/${order.totalOS})`}
                                >
                                  🔗 OS {order.osIndex}/{order.totalOS}
                                </span>
                                {(order.isSecondaryOS || order.financeiroUnificado) && (
                                  <span 
                                    className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                    title="Cobrança Unificada na Venda Principal"
                                  >
                                    Unificada
                                  </span>
                                )}
                              </div>
                            )}
                            {order.isDelayed ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-black text-red-400 bg-red-500/10 border border-red-500/30 px-2 py-0.5 rounded-md mt-1.5">
                                <AlertTriangle size={10} /> Entrega Atrasada
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 mt-1">
                                <Clock size={10} /> No Prazo
                              </span>
                            )}
                          </td>

                          {/* Cliente */}
                          <td className="px-5 py-4 min-w-[200px]">
                            <p className={`font-bold transition-colors text-sm flex items-center gap-2 flex-wrap ${
                              isLightRow ? "text-slate-900 group-hover:text-pink-700" : "text-white group-hover:text-pink-300"
                            }`}>
                              <span>{order.clientName}</span>
                              {order.titularClientName && order.titularClientName.toLowerCase() !== order.clientName.toLowerCase() && (
                                <span 
                                  className="text-[10px] bg-sky-500/15 text-sky-300 border border-sky-500/30 px-1.5 py-0.5 rounded font-bold flex items-center gap-1 shadow-2xs"
                                  title={`Titular da Compra / Faturamento: ${order.titularClientName}`}
                                >
                                  <User size={10} className="text-sky-400" />
                                  <span>Titular: {order.titularClientName}</span>
                                </span>
                              )}
                              {!order.isPatientDisplay && order.pacienteNome && order.pacienteNome.toLowerCase() !== order.clientName.toLowerCase() && (
                                <span className="text-[10px] bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/30 px-1.5 py-0.5 rounded font-black">
                                  Pac: {order.pacienteNome}
                                </span>
                              )}
                              {order.responsavelNome && order.responsavelNome !== 'S/RESPONSAVEL' && order.responsavelNome.trim() !== '' && order.responsavelNome.trim().toLowerCase() !== order.clientName.trim().toLowerCase() && order.responsavelNome.trim().toLowerCase() !== (order.titularClientName || '').trim().toLowerCase() && (
                                <span 
                                  className="text-[10px] bg-amber-500/15 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded font-bold flex items-center gap-1 shadow-2xs"
                                  title={`Responsável Legal: ${order.responsavelNome}${order.responsavelCpf ? ` | CPF: ${order.responsavelCpf}` : ''}`}
                                >
                                  <Users size={11} className="text-amber-400" />
                                  <span>Resp: {order.responsavelNome}</span>
                                </span>
                              )}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              {order.clientPhone && (
                                <span className="text-xs text-emerald-400 font-medium font-mono flex items-center gap-1">
                                  <Phone size={11} className="text-emerald-400" /> {order.clientPhone}
                                </span>
                              )}
                              {order.clientCPF && (
                                <span className="text-[11px] text-slate-400 font-mono">
                                  CPF: {formatCPF_CNPJ(order.clientCPF)}
                                </span>
                              )}
                              {order.instagram && (
                                <a
                                  href={buildInstagramUrl(order.instagram)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-pink-400 hover:text-pink-300 bg-pink-500/10 hover:bg-pink-500/20 px-1.5 py-0.5 rounded border border-pink-500/30 transition-all"
                                  title={`Instagram: ${order.instagram}`}
                                >
                                  <InstagramIcon size={11} />
                                  <span>{formatSocialHandle(order.instagram, '@')}</span>
                                </a>
                              )}
                              {order.facebook && (
                                <a
                                  href={buildFacebookUrl(order.facebook)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-400 hover:text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 px-1.5 py-0.5 rounded border border-blue-500/30 transition-all"
                                  title={`Facebook: ${order.facebook}`}
                                >
                                  <FacebookIcon size={11} />
                                  <span>{formatSocialHandle(order.facebook, '')}</span>
                                </a>
                              )}
                              {order.tiktok && (
                                <a
                                  href={buildTikTokUrl(order.tiktok)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 px-1.5 py-0.5 rounded border border-rose-500/30 transition-all"
                                  title={`TikTok: ${order.tiktok}`}
                                >
                                  <TikTokIcon size={11} />
                                  <span>{formatSocialHandle(order.tiktok, '@')}</span>
                                </a>
                              )}
                            </div>
                          </td>

                          {/* Descrição / Produto / Lente / Armação */}
                          <td className="px-5 py-4 min-w-[220px] max-w-xs">
                            <div className="space-y-1">
                              {order.armacao && (
                                <p className={`text-xs font-bold ${isLightRow ? "text-slate-900" : "text-slate-200"}`}>
                                  <span className={`text-[10px] font-black uppercase tracking-widest mr-1.5 ${isLightRow ? "text-amber-700" : "text-amber-400"}`}>Armação:</span>
                                  {order.armacao}
                                </p>
                              )}
                              {order.lente && (
                                <p className={`text-xs font-bold ${isLightRow ? "text-indigo-800" : "text-indigo-300"}`}>
                                  <span className={`text-[10px] font-black uppercase tracking-widest mr-1.5 ${isLightRow ? "text-indigo-600" : "text-indigo-400"}`}>Lente:</span>
                                  {order.lente}
                                </p>
                              )}
                              {!order.armacao && !order.lente && (
                                <p className={`text-xs font-bold ${isLightRow ? "text-slate-900" : "text-slate-200"}`}>{order.product}</p>
                              )}
                              {(order.cor || order.referenciaSku) && (
                                <p className={`text-[10px] ${isLightRow ? "text-amber-800" : "text-amber-300/80"}`}>
                                  {order.cor && <span className="mr-1.5 font-medium">Cor: {order.cor}</span>}
                                  {order.referenciaSku && <span className={isLightRow ? "text-slate-600" : "text-slate-400"}>Ref: {order.referenciaSku}</span>}
                                </p>
                              )}
                              {(order.tratamento || order.material) && (
                                <p className={`text-[10px] ${isLightRow ? "text-indigo-700" : "text-indigo-300/80"}`}>
                                  {order.tratamento && <span className="mr-1.5 font-medium">Trat: {order.tratamento}</span>}
                                  {order.material && <span className={isLightRow ? "text-slate-600" : "text-slate-400"}>Mat: {order.material}</span>}
                                </p>
                              )}
                              {order.detalhes && (
                                <p className={`text-[10px] italic line-clamp-2 ${isLightRow ? "text-slate-700" : "text-slate-300/90"}`}>
                                  {order.detalhes}
                                </p>
                              )}
                              {order.dioptria && (
                                <span className={`inline-block text-[10px] border px-2 py-0.5 rounded font-mono mt-0.5 ${isLightRow ? "bg-sky-50 text-sky-800 border-sky-300" : "bg-sky-500/10 text-sky-300 border-sky-500/20"}`}>
                                  {order.dioptria}
                                </span>
                              )}
                              {order.medico && (
                                <p className={`text-[10px] ${isLightRow ? "text-slate-600" : "text-slate-400"}`}>
                                  <span className="font-bold text-slate-500">Médico:</span> {order.medico}
                                </p>
                              )}
                            </div>
                          </td>

                          {/* Datas */}
                          <td className="px-5 py-4 whitespace-nowrap text-xs">
                            <div className="space-y-1">
                              <p className={isLightRow ? "text-slate-800" : "text-slate-300"}>
                                <span className="text-slate-500 font-bold">Venda:</span> {formatDate(order.dtVenda)}
                              </p>
                              <p className={order.isDelayed ? (isLightRow ? "text-red-600 font-bold" : "text-red-400 font-bold") : (isLightRow ? "text-amber-700 font-medium" : "text-slate-300 font-medium")}>
                                <span className="text-slate-500 font-normal">Previsão:</span> {formatDate(order.dtEntrega)}
                              </p>
                              <p className={order.dtChegada ? (isLightRow ? "text-cyan-700 font-bold" : "text-cyan-300 font-bold") : "text-slate-400"}>
                                <span className="text-slate-500 font-normal">Chegada:</span> {formatDate(order.dtChegada)}
                              </p>
                              <p className={(order.dtRetirada || order.status === "Entregue") ? (isLightRow ? "text-emerald-700 font-bold" : "text-emerald-400 font-bold") : "text-slate-400"}>
                                <span className="text-slate-500 font-normal">Retirada:</span> {formatDate(order.dtRetirada || (order.status === "Entregue" ? (order.dtEntregaReal || order.dtEntrega) : ""))}
                              </p>
                            </div>
                          </td>

                          {/* Financeiro */}
                          <td className="px-5 py-4 min-w-[210px] max-w-xs">
                            <p className={`font-black text-sm ${isLightRow ? "text-slate-900" : "text-white"}`}>
                              R$ {formatMoney(order.valorTotal)}
                            </p>
                            <div className={`text-[10px] space-y-0.5 mt-0.5 ${isLightRow ? "text-slate-600" : "text-slate-400"}`}>
                              <p>
                                <span className={`font-bold ${isLightRow ? "text-emerald-700" : "text-emerald-400"}`}>Sinal:</span> R$ {formatMoney(order.valorEntrada)}
                                {order.formaEntrada && parseCurrency(order.valorEntrada) > 0 ? ` (${order.formaEntrada})` : ''}
                              </p>
                              {parseCurrency(order.restante) > 0 ? (
                                <p>
                                  <span className={`font-bold ${isLightRow ? "text-rose-600" : "text-rose-400"}`}>Restante:</span> R$ {formatMoney(order.restante)}
                                  {order.formaRestante ? ` (${order.formaRestante})` : ''}
                                </p>
                              ) : (
                                <p className={`font-bold ${isLightRow ? "text-emerald-700" : "text-emerald-400"}`}>100% Quitado</p>
                              )}
                            </div>
                            {order.voucher && (
                              <div className="mt-1">
                                <span className={`inline-flex items-center gap-1 text-[9.5px] font-black border px-1.5 py-0.5 rounded shadow-2xs ${isLightRow ? "text-emerald-800 bg-emerald-50 border-emerald-300" : "text-emerald-300 bg-emerald-500/20 border-emerald-500/40"}`}>
                                  🎟️ {order.voucher} {parseCurrency(order.descontoVoucher) > 0 ? `(-R$ ${formatMoney(order.descontoVoucher)})` : ''}
                                </span>
                              </div>
                            )}
                            {order.isCortesia ? (
                              <div className="mt-1">
                                <span className={`inline-flex items-center gap-1 text-[9.5px] font-black border px-1.5 py-0.5 rounded shadow-2xs ${isLightRow ? "text-pink-800 bg-pink-50 border-pink-300" : "text-pink-200 bg-pink-500/20 border-pink-500/40"}`}>
                                  🎁 Cortesia (100% Desconto)
                                </span>
                              </div>
                            ) : parseCurrency(order.desconto) > 0 ? (
                              <div className="mt-1">
                                <span className={`inline-flex items-center gap-1 text-[9.5px] font-black border px-1.5 py-0.5 rounded shadow-2xs ${isLightRow ? "text-pink-800 bg-pink-50 border-pink-300" : "text-pink-300 bg-pink-500/15 border-pink-500/35"}`}>
                                  🏷️ Desc: -R$ {formatMoney(order.desconto)}{Number(order.descontoPercentual || 0) > 0 ? ` (${order.descontoPercentual}%)` : ''}
                                </span>
                              </div>
                            ) : null}
                            {order.formasPagamentoLimpa && (
                              <div className={`mt-1.5 pt-1.5 border-t ${isLightRow ? "border-slate-200" : "border-white/5"}`}>
                                <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-0.5">Forma de Pagamento:</span>
                                <p className={`text-[10px] font-bold whitespace-pre-wrap leading-tight p-1.5 rounded-lg border font-mono ${isLightRow ? "text-slate-800 bg-slate-100 border-slate-300" : "text-slate-300 bg-white/[0.03] border-white/5"}`}>
                                  {order.formasPagamentoLimpa}
                                </p>
                              </div>
                            )}
                            {(order.boletoTitularTipo || order.raw?.BOLETO_TITULAR_TIPO) && (
                              <div className="mt-1">
                                <span className={`inline-flex items-center gap-1 text-[9px] font-black uppercase px-1.5 py-0.5 rounded border ${
                                  (order.boletoTitularTipo || order.raw?.BOLETO_TITULAR_TIPO) === 'responsavel'
                                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                }`}>
                                  <Users size={10} className={(order.boletoTitularTipo || order.raw?.BOLETO_TITULAR_TIPO) === 'responsavel' ? 'text-amber-400' : 'text-emerald-400'} />
                                  Titular: {(order.boletoTitularTipo || order.raw?.BOLETO_TITULAR_TIPO) === 'responsavel' ? 'Responsável' : 'Cliente'}
                                </span>
                              </div>
                            )}
                          </td>

                          {/* Seletor de Status (Semáforo Verde, Amarela e Vermelha) */}
                          <td className="px-5 py-4 whitespace-nowrap">
                            <div className="flex flex-col gap-1.5">
                              {isVendedor ? (
                                <span 
                                  className={"inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider rounded-xl px-3 py-2 border cursor-default select-none " + statusConf.badgeClass}
                                  title="Vendedor: Somente visualização."
                                >
                                  <span className={`w-2 h-2 rounded-full ${statusConf.dotClass}`} />
                                  <span>{statusConf.icon} {statusConf.label}</span>
                                </span>
                              ) : (
                                <select
                                  value={order.status}
                                  onChange={(e) => handleUpdateStatus(order, e.target.value)}
                                  className={"text-xs font-black uppercase tracking-wider rounded-xl px-3 py-2 border cursor-pointer focus:outline-none transition-all " + statusConf.badgeClass}
                                >
                                  <option value="Aguardando Confirmação" className="bg-slate-900 text-sky-300 font-bold">
                                    🔵 Aguardando Confirmação (Azul)
                                  </option>
                                  <option value="Pendente de Correção" className="bg-slate-900 text-amber-300 font-bold">
                                    🟡 Pendente de Correção (Amarelo)
                                  </option>
                                  <option value="Ajustada / Editada" className="bg-slate-900 text-purple-300 font-bold">
                                    🟣 Ajustada / Editada (Roxo)
                                  </option>
                                  <option value="No Laboratório" className="bg-slate-900 text-rose-300 font-bold">
                                    🔴 No Laboratório (Vermelho)
                                  </option>
                                  <option value="Aguardando Lente" className="bg-slate-900 text-rose-300 font-bold">
                                    🔴 Aguardando Lente (Vermelho)
                                  </option>
                                  <option value="Em Produção" className="bg-slate-900 text-amber-300 font-bold">
                                    🟡 Em Produção / Montagem (Amarelo)
                                  </option>
                                  <option value="Pronto para Retirada" className="bg-slate-900 text-yellow-300 font-bold">
                                    🟡 Pronto para Retirada (Amarelo)
                                  </option>
                                  {isAdmin && (
                                    <option value="Pendente de Entrega" className="bg-white text-slate-900 font-bold">
                                      ⚪ Pendente de Entrega (2º Confere - Branco)
                                    </option>
                                  )}
                                  <option value="Entregue" className="bg-slate-900 text-emerald-300 font-bold">
                                    🟢 Entregue ao Cliente (Verde)
                                  </option>
                                  <option value="Cancelada" className="bg-slate-900 text-slate-400 font-bold">
                                    ⚫ Cancelada
                                  </option>
                                </select>
                              )}

                              {order.status === "Aguardando Confirmação" ? (
                                isVendedor ? (
                                  <span className="flex items-center justify-center gap-1 text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-300 select-none cursor-default">
                                    <Clock size={11} className="text-sky-400" />
                                    <span>Aguardando Fin.</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setApprovalModalOrder(order)}
                                    className="flex items-center justify-center gap-1 text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg border border-sky-500/40 bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 transition-all shadow-md shadow-sky-500/10 active:scale-95"
                                    title="Conferir pagamento e liberar montagem"
                                  >
                                    <ShieldCheck size={12} className="text-sky-400" />
                                    <span>Conferir Pgto</span>
                                  </button>
                                )
                              ) : order.status === "Pendente de Correção" || order.motivoAjuste ? (
                                <button
                                  type="button"
                                  onClick={() => isAdmin ? handleOpenAdjustmentModal(order) : handleOpenAuditModal(order)}
                                  className="flex items-center justify-center gap-1 text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg border border-amber-500/40 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 transition-all shadow-md active:scale-95"
                                  title="Ver ou editar pendências de ajuste solicitadas pela administração"
                                >
                                  <AlertTriangle size={12} className="text-amber-400" />
                                  <span>Ver Ajuste 🟡</span>
                                </button>
                              ) : order.status === "Ajustada / Editada" || order.corSemaforo === "Roxo" ? (
                                isVendedor ? (
                                  <span className="flex items-center justify-center gap-1 text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg border border-purple-500/30 bg-purple-500/10 text-purple-300 select-none cursor-default">
                                    <Clock size={11} className="text-purple-400" />
                                    <span>Ajustada (Reavaliação)</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setApprovalModalOrder(order)}
                                    className="flex items-center justify-center gap-1 text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg border border-purple-500/40 bg-purple-500/20 text-purple-200 hover:bg-purple-500/30 transition-all shadow-md shadow-purple-500/15 active:scale-95"
                                    title="Aprovar ajuste e liberar montagem"
                                  >
                                    <ShieldCheck size={12} className="text-purple-300" />
                                    <span>Aprovar Ajuste 🟣</span>
                                  </button>
                                )
                              ) : (
                                isVendedor ? (
                                  <div 
                                    className={`flex items-center justify-between gap-1 text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg border select-none cursor-default ${
                                      (order.raw['PAGAMENTO_CONFERIDO'] === true || order.raw['PAGAMENTO_CONFERIDO'] === 'Sim') 
                                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' 
                                        : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                                    }`}
                                    title="Conferência Financeira (Apenas visualização para vendedores)"
                                  >
                                    {(order.raw['PAGAMENTO_CONFERIDO'] === true || order.raw['PAGAMENTO_CONFERIDO'] === 'Sim') ? (
                                      <><CheckCircle2 size={12}/> Financeiro Liberado</>
                                    ) : (
                                      <><DollarSign size={12}/> Pendente Fin.</>
                                    )}
                                  </div>
                                ) : (
                                  <button 
                                    type="button"
                                    onClick={() => handleTogglePgtoConferido(order)}
                                    className={`flex items-center justify-between gap-1 text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg border transition-all ${
                                      (order.raw['PAGAMENTO_CONFERIDO'] === true || order.raw['PAGAMENTO_CONFERIDO'] === 'Sim') 
                                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20' 
                                        : 'bg-rose-500/10 text-rose-400 border-rose-500/30 hover:bg-rose-500/20'
                                    }`}
                                    title="Conferência Financeira (Liberação para Produção)"
                                  >
                                    {(order.raw['PAGAMENTO_CONFERIDO'] === true || order.raw['PAGAMENTO_CONFERIDO'] === 'Sim') ? (
                                      <><CheckCircle2 size={12}/> Financeiro Liberado</>
                                    ) : (
                                      <><DollarSign size={12}/> Pendente Financeiro</>
                                    )}
                                  </button>
                                )
                              )}

                              {isAdmin && order.isConfirmed && !isLightRow && order.status !== "Entregue" && order.status !== "Cancelada" && (
                                <button
                                  type="button"
                                  onClick={() => handleSecondConfirmation(order)}
                                  className="text-[10px] text-slate-900 bg-white hover:bg-slate-100 px-2.5 py-1 rounded-lg border border-white/80 transition-all font-black flex items-center gap-1 w-fit shadow-xs"
                                  title="2º Confere (Somente Admin): mover para Pendente de Entrega (fundo branco)"
                                >
                                  <ShieldCheck size={11} className="text-emerald-600" />
                                  <span>2º Confere · Entrega</span>
                                </button>
                              )}

                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => openDeliveryManagementModal(order, 'manage')}
                                  className={`text-[10px] px-2 py-0.5 rounded-lg border transition-all font-bold flex items-center justify-between gap-1 w-fit ${
                                    isLightRow
                                      ? "text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border-emerald-300"
                                      : "text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/20"
                                  }`}
                                  title="Gestão de Entrega: Previsão, Data de Chegada e Data de Retirada (Somente Admin)"
                                >
                                  <span>📦 {order.status === "Entregue" ? `Baixa: ${formatDate(order.dtRetirada || order.dtEntregaReal || order.dtEntrega)}` : 'Gestão de Entrega'}</span>
                                  <span className="text-[9px] underline ml-1">Editar</span>
                                </button>
                              )}
                            </div>
                          </td>

                          {/* Ações */}
                          <td className="px-5 py-4 whitespace-nowrap text-right">
                            <div className="flex items-center justify-end gap-2">
                              {/* Botão Conferir Dados & Docs na Tabela */}
                              <button
                                type="button"
                                onClick={() => handleOpenAuditModal(order)}
                                className={`w-9 h-9 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                  isLightRow
                                    ? "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-300"
                                    : "bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border-indigo-500/30"
                                }`}
                                title="Conferir Dados Cadastrais e Documentos Anexados"
                              >
                                <FileText size={15} />
                              </button>

                              {/* Botão Solicitar Ajuste (Amarelo 🟡) - Admin Only na Tabela */}
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenAdjustmentModal(order)}
                                  className={`w-9 h-9 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                    isLightRow
                                      ? "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300"
                                      : "bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30"
                                  }`}
                                  title="Solicitar Ajuste na OS (Semáforo Amarelo 🟡)"
                                >
                                  <AlertTriangle size={15} />
                                </button>
                              )}
                              {order.clientPhone && (
                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsApp(order)}
                                  className={`w-9 h-9 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                    isLightRow
                                      ? "bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-300"
                                      : "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border-emerald-500/25"
                                  }`}
                                  title="Enviar aviso para o WhatsApp do Cliente"
                                >
                                  <MessageCircle size={15} />
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handlePrint(order)}
                                className={`w-9 h-9 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                  isLightRow
                                    ? "bg-sky-50 hover:bg-sky-100 text-sky-700 border-sky-300"
                                    : "bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border-sky-500/25"
                                }`}
                                title="Imprimir Ordem de Serviço"
                              >
                                <Printer size={15} />
                              </button>

                              <button
                                type="button"
                                onClick={() => handlePrintReceipt(order)}
                                className={`w-9 h-9 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                  isLightRow
                                    ? "bg-teal-50 hover:bg-teal-100 text-teal-700 border-teal-300"
                                    : "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border-emerald-500/25"
                                }`}
                                title="Imprimir Comprovante / Recibo da Venda ao Consumidor"
                              >
                                <Receipt size={15} />
                              </button>

                              <button
                                type="button"
                                onClick={() => setEditingOrder(order)}
                                className={`w-9 h-9 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                  isLightRow
                                    ? "bg-pink-50 hover:bg-pink-100 text-pink-700 border-pink-300"
                                    : "bg-pink-500/10 hover:bg-pink-500/20 text-pink-400 border-pink-500/25"
                                }`}
                                title="Editar Dados da OS"
                              >
                                <Edit2 size={15} />
                              </button>

                              {order.isMultiOS && (
                                <button
                                  type="button"
                                  onClick={() => handlePrintAllOS(order)}
                                  className={`h-9 px-2.5 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                    isLightRow
                                      ? "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-300"
                                      : "bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border-indigo-500/40"
                                  }`}
                                  title={`Imprimir Todas as ${order.totalOS || 'Múltiplas'} OSs Desta Venda juntas`}
                                >
                                  <span className="text-xs font-bold flex items-center gap-1">
                                    <Printer size={14} />
                                    <span className="text-[10px]">({order.totalOS})</span>
                                  </span>
                                </button>
                              )}

                              {order.status !== "Aguardando Confirmação" && order.status !== "Cancelada" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handlePrintLab(order)}
                                    className={`w-9 h-9 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                      isLightRow
                                        ? "bg-fuchsia-50 hover:bg-fuchsia-100 text-fuchsia-700 border-fuchsia-300"
                                        : "bg-fuchsia-500/10 hover:bg-fuchsia-500/20 text-fuchsia-400 border-fuchsia-500/25"
                                    }`}
                                    title="Imprimir OS de Laboratório"
                                  >
                                    <FlaskConical size={15} />
                                  </button>
                                  {order.isMultiOS && (
                                    <button
                                      type="button"
                                      onClick={() => handlePrintAllLab(order)}
                                      className={`h-9 px-2.5 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                        isLightRow
                                          ? "bg-purple-50 hover:bg-purple-100 text-purple-700 border-purple-300"
                                          : "bg-purple-500/20 hover:bg-purple-500/30 text-purple-300 border-purple-500/40"
                                      }`}
                                      title={`Imprimir Todos os Labs das ${order.totalOS} OSs vinculadas`}
                                    >
                                      <span className="text-xs font-bold flex items-center gap-1">
                                        <FlaskConical size={14} />
                                        <span className="text-[10px]">({order.totalOS})</span>
                                      </span>
                                    </button>
                                  )}
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => openLabelModal(order)}
                                className={`w-9 h-9 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                  isLightRow
                                    ? "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300"
                                    : "bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border-amber-500/25"
                                }`}
                                title="Imprimir Etiqueta Envelope Lab (50x30mm)"
                              >
                                <Tag size={15} />
                              </button>

                              {order.isMultiOS && (
                                <button
                                  type="button"
                                  onClick={() => handlePrintAllLabels(order)}
                                  className={`h-9 px-2.5 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                    isLightRow
                                      ? "bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-400"
                                      : "bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-500/40"
                                  }`}
                                  title={`Imprimir Todas as Etiquetas das ${order.totalOS} OSs vinculadas`}
                                >
                                  <span className="text-xs font-bold flex items-center gap-1">
                                    <Tag size={14} />
                                    <span className="text-[10px]">({order.totalOS})</span>
                                  </span>
                                </button>
                              )}

                              {isAdmin && onDeleteRow && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteOS(order)}
                                  className={`w-9 h-9 inline-flex items-center justify-center rounded-xl transition-all border shadow-xs hover:shadow-sm hover:-translate-y-[1px] active:scale-95 ${
                                    isLightRow
                                      ? "bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-600 border-rose-300"
                                      : "bg-rose-500/10 hover:bg-rose-500 hover:text-white text-rose-400 border-rose-500/25"
                                  }`}
                                  title="Excluir OS e Financeiro Vinculado (Somente Admin)"
                                >
                                  <Trash2 size={15} />
                                </button>
                              )}
                            </div>
                          </td>

                        </tr>

                        {/* Sub-linha com Informações Detalhadas Abaixo (na tabela) */}
                        {!isCollapsed && (
                          <tr className={isLightRow ? "bg-slate-50 border-b border-slate-200 text-slate-900" : "bg-black/30 border-b border-white/5"}>
                            <td colSpan={7} className="p-4">
                              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 animate-in fade-in duration-150">
                                
                                {/* Bloco 1: Armação & Lente */}
                                <div className={`border rounded-xl p-3.5 space-y-2 ${isLightRow ? "bg-white border-slate-200" : "bg-white/[0.02] border-white/5"}`}>
                                  <div className={`flex items-center gap-2 text-xs font-black uppercase tracking-wider ${isLightRow ? "text-pink-700" : "text-pink-400"}`}>
                                    <Glasses size={15} />
                                    <span>Armação & Lente</span>
                                  </div>
                                  <div className="space-y-1.5 text-xs">
                                    <div>
                                      <span className={`text-[10px] font-black uppercase tracking-wider block ${isLightRow ? "text-amber-700" : "text-amber-400/80"}`}>Armação</span>
                                      <p className={`font-bold ${isLightRow ? "text-slate-900" : "text-white"}`}>{order.armacao || "Armação própria do cliente"}</p>
                                      {(order.cor || order.referenciaSku) && (
                                        <p className={`text-[10px] mt-0.5 ${isLightRow ? "text-amber-800" : "text-amber-300/80"}`}>
                                          {order.cor && <span className="mr-1.5 font-medium">Cor: {order.cor}</span>}
                                          {order.referenciaSku && <span className={isLightRow ? "text-slate-600" : "text-slate-400"}>Ref: {order.referenciaSku}</span>}
                                        </p>
                                      )}
                                    </div>
                                    <div>
                                      <span className={`text-[10px] font-black uppercase tracking-wider block ${isLightRow ? "text-indigo-700" : "text-indigo-400/80"}`}>Lente</span>
                                      <p className={`font-bold ${isLightRow ? "text-indigo-950" : "text-indigo-200"}`}>{order.lente || (!order.armacao ? order.product : "") || "Não informada"}</p>
                                      {(order.tratamento || order.material) && (
                                        <p className={`text-[10px] mt-0.5 ${isLightRow ? "text-indigo-700" : "text-indigo-300/80"}`}>
                                          {order.tratamento && <span className="mr-1.5 font-medium">Trat: {order.tratamento}</span>}
                                          {order.material && <span className={isLightRow ? "text-slate-600" : "text-slate-400"}>Mat: {order.material}</span>}
                                        </p>
                                      )}
                                    </div>
                                    {order.detalhes && (
                                      <div>
                                        <span className={`text-[10px] font-black uppercase tracking-wider block ${isLightRow ? "text-slate-500" : "text-slate-400"}`}>Detalhes do Produto</span>
                                        <p className={`text-xs italic ${isLightRow ? "text-slate-700" : "text-slate-300"}`}>{order.detalhes}</p>
                                      </div>
                                    )}
                                    {Array.isArray(order.itens) && order.itens.length > 0 && (
                                      <div className={`pt-1 border-t space-y-0.5 ${isLightRow ? "border-slate-200" : "border-white/5"}`}>
                                        <span className={`text-[9.5px] font-black uppercase tracking-wider block ${isLightRow ? "text-emerald-700" : "text-emerald-400"}`}>Itens ({order.itens.length}):</span>
                                        {order.itens.map((it, iIdx) => (
                                          <p key={iIdx} className={`text-[10.5px] ${isLightRow ? "text-slate-700" : "text-slate-300"}`}>
                                            • <strong className={isLightRow ? "text-slate-900" : "text-white"}>{it.qtd || it.quantidade || 1}x {it.nome || it.produto || it.PRODUTO}</strong>
                                          </p>
                                        ))}
                                      </div>
                                    )}
                                    {order.laboratorio && (
                                      <div>
                                        <span className={`text-[10px] font-black uppercase tracking-wider block ${isLightRow ? "text-cyan-700" : "text-cyan-400/80"}`}>Laboratório</span>
                                        <p className={`font-medium ${isLightRow ? "text-cyan-900" : "text-cyan-300"}`}>{order.laboratorio}</p>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {/* Bloco 2: Prescrição Óptica */}
                                <div className={`border rounded-xl p-3.5 space-y-2 ${isLightRow ? "bg-white border-slate-200" : "bg-white/[0.02] border-white/5"}`}>
                                  <div className={`flex items-center justify-between text-xs font-black uppercase tracking-wider ${isLightRow ? "text-cyan-700" : "text-cyan-400"}`}>
                                    <div className="flex items-center gap-2">
                                      <Eye size={15} />
                                      <span>Grau Óptico</span>
                                    </div>
                                    {order.adicao && (
                                      <span className={`text-[10px] border px-1.5 py-0.5 rounded font-mono font-bold ${
                                        isLightRow ? "bg-cyan-50 text-cyan-800 border-cyan-300" : "bg-cyan-500/10 text-cyan-300 border-cyan-500/20"
                                      }`}>
                                        Adição: +{order.adicao}
                                      </span>
                                    )}
                                  </div>

                                  {hasDetailedDioptria ? (
                                    <div className="overflow-x-auto">
                                      <table className="w-full text-center text-[11px] font-mono border-collapse">
                                        <thead>
                                          <tr className={`text-[9px] uppercase tracking-wider ${isLightRow ? "text-slate-600 bg-slate-100" : "text-slate-400 bg-white/5"}`}>
                                            <th className="py-1 px-1 text-left">Olho</th>
                                            <th className="py-1 px-1">Esf</th>
                                            <th className="py-1 px-1">Cil</th>
                                            <th className="py-1 px-1">Eixo</th>
                                            <th className="py-1 px-1">DNP</th>
                                            <th className="py-1 px-1">Alt</th>
                                          </tr>
                                        </thead>
                                        <tbody className={`divide-y ${isLightRow ? "divide-slate-200" : "divide-white/5"}`}>
                                          <tr className={isLightRow ? "hover:bg-slate-50" : "hover:bg-white/[0.02]"}>
                                            <td className={`py-1 px-1 text-left font-bold ${isLightRow ? "text-cyan-700" : "text-cyan-300"}`}>OD</td>
                                            <td className={`py-1 px-1 font-bold ${isLightRow ? "text-slate-900" : "text-white"}`}>{order.odEsf || '—'}</td>
                                            <td className={`py-1 px-1 ${isLightRow ? "text-slate-700" : "text-slate-300"}`}>{order.odCil || '—'}</td>
                                            <td className={`py-1 px-1 ${isLightRow ? "text-slate-700" : "text-slate-300"}`}>{order.odEixo ? `${order.odEixo}°` : '—'}</td>
                                            <td className={`py-1 px-1 ${isLightRow ? "text-slate-700" : "text-slate-300"}`}>{order.odDnp || '—'}</td>
                                            <td className={`py-1 px-1 ${isLightRow ? "text-slate-700" : "text-slate-300"}`}>{order.odAlt || '—'}</td>
                                          </tr>
                                          <tr className={isLightRow ? "hover:bg-slate-50" : "hover:bg-white/[0.02]"}>
                                            <td className={`py-1 px-1 text-left font-bold ${isLightRow ? "text-cyan-700" : "text-cyan-300"}`}>OE</td>
                                            <td className={`py-1 px-1 font-bold ${isLightRow ? "text-slate-900" : "text-white"}`}>{order.oeEsf || '—'}</td>
                                            <td className={`py-1 px-1 ${isLightRow ? "text-slate-700" : "text-slate-300"}`}>{order.oeCil || '—'}</td>
                                            <td className={`py-1 px-1 ${isLightRow ? "text-slate-700" : "text-slate-300"}`}>{order.oeEixo ? `${order.oeEixo}°` : '—'}</td>
                                            <td className={`py-1 px-1 ${isLightRow ? "text-slate-700" : "text-slate-300"}`}>{order.oeDnp || '—'}</td>
                                            <td className={`py-1 px-1 ${isLightRow ? "text-slate-700" : "text-slate-300"}`}>{order.oeAlt || '—'}</td>
                                          </tr>
                                        </tbody>
                                      </table>
                                    </div>
                                  ) : (
                                    <p className={`text-xs font-mono font-bold p-2 rounded-lg border ${
                                      isLightRow ? "text-cyan-800 bg-slate-50 border-slate-200" : "text-cyan-300 bg-black/40 border-white/5"
                                    }`}>
                                      {order.dioptria || "Grau não informado"}
                                    </p>
                                  )}
                                  {(order.odPertoEsf || order.oePertoEsf || order.odPertoCil || order.oePertoCil) && (
                                    <div className={`text-[10px] font-mono p-1.5 rounded-lg border ${isLightRow ? "bg-amber-50 border-amber-200 text-amber-900" : "bg-amber-500/10 border-amber-500/20 text-amber-200"}`}>
                                      <span className="font-black uppercase mr-1">Perto:</span>
                                      OD {order.odPertoEsf || '—'}/{order.odPertoCil || '—'}{order.odPertoEixo ? ` x${order.odPertoEixo}°` : ''} · OE {order.oePertoEsf || '—'}/{order.oePertoCil || '—'}{order.oePertoEixo ? ` x${order.oePertoEixo}°` : ''}
                                    </div>
                                  )}
                                  {(order.ponteAro || order.diagonalMaior || order.alturaVertical || order.ponte || order.aro) && (
                                    <div className={`text-[9.5px] font-mono flex flex-wrap gap-1 ${isLightRow ? "text-sky-800" : "text-sky-300/90"}`}>
                                      {order.ponteAro && <span className={`px-1.5 py-0.5 rounded border ${isLightRow ? "bg-sky-50 border-sky-200" : "bg-sky-500/10 border-sky-500/20"}`}>Ponte+Aro: {order.ponteAro}</span>}
                                      {order.diagonalMaior && <span className={`px-1.5 py-0.5 rounded border ${isLightRow ? "bg-sky-50 border-sky-200" : "bg-sky-500/10 border-sky-500/20"}`}>Diag: {order.diagonalMaior}</span>}
                                      {order.alturaVertical && <span className={`px-1.5 py-0.5 rounded border ${isLightRow ? "bg-sky-50 border-sky-200" : "bg-sky-500/10 border-sky-500/20"}`}>Alt.V: {order.alturaVertical}</span>}
                                      {order.ponte && <span className={`px-1.5 py-0.5 rounded border ${isLightRow ? "bg-sky-50 border-sky-200" : "bg-sky-500/10 border-sky-500/20"}`}>Ponte: {order.ponte}</span>}
                                      {order.aro && <span className={`px-1.5 py-0.5 rounded border ${isLightRow ? "bg-sky-50 border-sky-200" : "bg-sky-500/10 border-sky-500/20"}`}>Aro: {order.aro}</span>}
                                    </div>
                                  )}
                                  {order.fotoReceita && (
                                    <button
                                      type="button"
                                      onClick={() => setAuditImagePreview({ title: `Receita Médica - OS #${order.osNumber}`, url: order.fotoReceita })}
                                      className={`w-full px-2 py-1 rounded-lg border text-[10px] font-black uppercase flex items-center justify-center gap-1 transition-all ${
                                        isLightRow
                                          ? "bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-800"
                                          : "bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/30 text-amber-300"
                                      }`}
                                    >
                                      <Eye size={11} /> Ver Receita Anexada
                                    </button>
                                  )}
                                </div>

                                {/* Bloco 3: Datas & Prazos */}
                                <div className={`border rounded-xl p-3.5 space-y-1.5 text-xs ${isLightRow ? "bg-white border-slate-200" : "bg-white/[0.02] border-white/5"}`}>
                                  <div className={`flex items-center justify-between gap-2 text-xs font-black uppercase tracking-wider mb-1 ${isLightRow ? "text-amber-700" : "text-amber-400"}`}>
                                    <div className="flex items-center gap-2">
                                      <Calendar size={15} />
                                      <span>Datas & Prazos</span>
                                    </div>
                                    {isAdmin && (
                                      <button
                                        type="button"
                                        onClick={() => openDeliveryManagementModal(order, 'manage')}
                                        className={`text-[9.5px] font-black px-2 py-0.5 rounded border normal-case tracking-normal ${
                                          isLightRow ? "bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-300" : "bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30"
                                        }`}
                                      >
                                        Gestão de Entrega
                                      </button>
                                    )}
                                  </div>
                                  <div className="flex justify-between">
                                    <span className={isLightRow ? "text-slate-600" : "text-slate-400"}>Venda:</span>
                                    <span className={`font-bold ${isLightRow ? "text-slate-900" : "text-white"}`}>{formatDate(order.dtVenda)}</span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span className={isLightRow ? "text-slate-600" : "text-slate-400"}>Previsão:</span>
                                    <span className={order.isDelayed ? (isLightRow ? "text-rose-600 font-black" : "text-rose-400 font-black") : (isLightRow ? "text-amber-700 font-bold" : "text-amber-300 font-bold")}>
                                      {formatDate(order.dtEntrega)}
                                    </span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span className={isLightRow ? "text-slate-600" : "text-slate-400"}>Chegada:</span>
                                    <span className={order.dtChegada ? (isLightRow ? "text-cyan-700 font-bold" : "text-cyan-300 font-bold") : "text-slate-400"}>
                                      {formatDate(order.dtChegada)}
                                    </span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span className={isLightRow ? "text-slate-600" : "text-slate-400"}>Retirada:</span>
                                    <span className={(order.dtRetirada || order.status === "Entregue") ? (isLightRow ? "text-emerald-700 font-bold" : "text-emerald-400 font-bold") : "text-slate-400"}>
                                      {formatDate(order.dtRetirada || (order.status === "Entregue" ? (order.dtEntregaReal || order.dtEntrega) : ""))}
                                    </span>
                                  </div>
                                  {order.quemRetirou && (
                                    <p className={`text-[10px] pt-1 border-t ${isLightRow ? "text-slate-600 border-slate-200" : "text-slate-400 border-white/5"}`}>
                                      Retirou: {order.quemRetirou}
                                    </p>
                                  )}
                                  {order.observacoes && (
                                    <div className={`text-[10px] p-1.5 rounded-lg border ${isLightRow ? "text-slate-700 bg-slate-50 border-slate-200" : "text-slate-200 bg-white/[0.03] border-white/10"}`}>
                                      <span className="font-black uppercase text-[9px] block opacity-70">Obs. da OS:</span>
                                      {order.observacoes}
                                    </div>
                                  )}
                                  {order.obsEntrega && (
                                    <p className={`text-[10px] italic ${isLightRow ? "text-slate-600" : "text-slate-300"}`}>"{order.obsEntrega}"</p>
                                  )}
                                </div>

                                {/* Bloco 4: Financeiro */}
                                <div className={`border rounded-xl p-3.5 space-y-1.5 text-xs ${isLightRow ? "bg-white border-slate-200" : "bg-white/[0.02] border-white/5"}`}>
                                  <div className={`flex items-center justify-between text-xs font-black uppercase tracking-wider mb-1 ${isLightRow ? "text-emerald-700" : "text-emerald-400"}`}>
                                    <div className="flex items-center gap-2">
                                      <CreditCard size={15} />
                                      <span>Financeiro</span>
                                    </div>
                                    <span className={`font-black ${isLightRow ? "text-slate-900" : "text-white"}`}>R$ {formatMoney(order.valorTotal)}</span>
                                  </div>
                                  <div className="flex justify-between items-center gap-2">
                                    <span className={isLightRow ? "text-slate-600" : "text-slate-400"}>Sinal:</span>
                                    <span className={`font-bold ${isLightRow ? "text-emerald-700" : "text-emerald-400"}`}>
                                      R$ {formatMoney(order.valorEntrada)}
                                      {order.formaEntrada && parseCurrency(order.valorEntrada) > 0 ? ` (${order.formaEntrada})` : ''}
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-center gap-2">
                                    <span className={isLightRow ? "text-slate-600" : "text-slate-400"}>Restante:</span>
                                    <span className={parseCurrency(order.restante) > 0 ? (isLightRow ? "text-rose-600 font-black" : "text-rose-400 font-black") : (isLightRow ? "text-emerald-700 font-bold" : "text-emerald-400 font-bold")}>
                                      {parseCurrency(order.restante) > 0
                                        ? `R$ ${formatMoney(order.restante)}${order.formaRestante ? ` (${order.formaRestante})` : ''}`
                                        : "100% Quitado"}
                                    </span>
                                  </div>
                                  {order.formasPagamentoLimpa && (
                                    <p className={`text-[10px] font-mono p-1.5 rounded border truncate font-bold ${isLightRow ? "text-slate-800 bg-slate-100 border-slate-300" : "text-slate-300 bg-black/40 border-white/5"}`}>
                                      {order.formasPagamentoLimpa}
                                    </p>
                                  )}
                                </div>

                              </div>
                            </td>
                          </tr>
                        )}

                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : (
        <div className="glass-card p-16 text-center rounded-2xl space-y-3">
          <ClipboardList size={48} className="text-slate-600 mx-auto mb-2" />
          <h3 className="text-xl font-bold text-white">Nenhuma Ordem de Serviço encontrada</h3>
          <p className="text-slate-400 text-sm">
            {allOrders.length > 0
              ? `Existem ${allOrders.length} OS(s) cadastradas, mas nenhuma corresponde aos filtros ativos no momento.`
              : 'Nenhuma OS foi localizada na base sincronizada até o momento.'}
          </p>
          {search.trim() && hiddenMatchesCount > 0 && (
            <div className="max-w-lg mx-auto mt-3 p-4 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-bold space-y-2.5">
              <p>
                Encontramos {hiddenMatchesCount} OS(s) correspondentes à sua busca em outra loja, status ou período!
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedUnit("ALL");
                  setSelectedStatusFilter("ALL");
                  setConfirmationFilter("ALL");
                  setDateFilterPreset("ALL");
                  setDateFilterStart("");
                  setDateFilterEnd("");
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition-all shadow-lg shadow-amber-500/20"
              >
                Mostrar Todas as {hiddenMatchesCount} OS(s)
              </button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            {allOrders.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedUnit("ALL");
                  setSelectedStatusFilter("ALL");
                  setConfirmationFilter("ALL");
                  setDateFilterPreset("ALL");
                  setDateFilterStart("");
                  setDateFilterEnd("");
                  setSearch("");
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-pink-500 hover:bg-pink-400 text-white text-xs font-black transition-all shadow-lg shadow-pink-500/20"
              >
                Limpar Todos os Filtros ({allOrders.length} OSs)
              </button>
            )}
            {typeof onForceResync === 'function' && (allOrders.length === 0 || clientsData.length === 0 || !search.trim()) && (
              <button
                type="button"
                onClick={handleManualSyncCloud}
                disabled={isSyncingCloud}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 text-xs font-black transition-all disabled:opacity-60"
              >
                <RefreshCw size={14} className={isSyncingCloud ? "animate-spin" : ""} />
                {isSyncingCloud ? "Sincronizando Nuvem..." : "Sincronizar Nuvem"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ─── MODAL DE CONFERÊNCIA FINANCEIRA & APROVAÇÃO DE OS (GERAÇÃO DE DUPLICATAS) ─── */}
      {approvalModalOrder && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="bg-[#0f172a] border border-sky-500/40 rounded-3xl p-5 sm:p-8 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl space-y-5 animate-in zoom-in-95 duration-200 relative erp-scroll">
            
            {/* Cabeçalho */}
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-sky-500/20 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                  <ShieldCheck size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-white flex items-center gap-2">
                    Conferência Financeira de OS
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/30 font-black">Azul 🔵</span>
                  </h3>
                  <p className="text-xs text-slate-400 font-mono">
                    OS #{approvalModalOrder.osNumber} · Unidade {approvalModalOrder.unit}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setApprovalModalOrder(null)}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all"
              >
                <X size={18} />
              </button>
            </div>

            {/* Ficha da OS & Cliente */}
            <div className="bg-white/5 rounded-2xl p-4 border border-white/5 space-y-2 text-xs">
              <div className="flex justify-between items-center pb-2 border-b border-white/5">
                <span className="text-slate-400 font-bold uppercase tracking-wider text-[10px]">Cliente:</span>
                <span className="text-white font-black text-sm">{approvalModalOrder.clientName}</span>
              </div>
              {approvalModalOrder.clientCPF && (
                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-bold text-[10px] uppercase">CPF:</span>
                  <span className="text-slate-300 font-mono">{formatCPF_CNPJ(approvalModalOrder.clientCPF)}</span>
                </div>
              )}
              <div className="flex justify-between items-center">
                <span className="text-slate-400 font-bold text-[10px] uppercase">Produto:</span>
                <span className="text-slate-200 font-medium">{approvalModalOrder.product}</span>
              </div>
              {approvalModalOrder.dtEntrega && (
                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-bold text-[10px] uppercase">Previsão de Entrega:</span>
                  <span className="text-sky-300 font-bold">{formatDate(approvalModalOrder.dtEntrega)}</span>
                </div>
              )}
            </div>

            {/* Grade de Valores e Sinal */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="bg-white/5 p-3 rounded-xl border border-white/5 text-center">
                <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">Valor Total</span>
                <span className="text-sm sm:text-base font-black text-white">R$ {formatMoney(approvalModalOrder.valorTotal)}</span>
              </div>
              <div className="bg-emerald-500/10 p-3 rounded-xl border border-emerald-500/20 text-center">
                <span className="text-[10px] font-black uppercase text-emerald-400 block mb-1">Sinal / Entrada</span>
                <span className="text-sm sm:text-base font-black text-emerald-300 block">R$ {formatMoney(approvalModalOrder.valorEntrada)}</span>
                {approvalModalOrder.formaEntrada && parseCurrency(approvalModalOrder.valorEntrada) > 0 && (
                  <span className="text-[9px] font-black uppercase text-emerald-400/90 mt-0.5 block">{approvalModalOrder.formaEntrada}</span>
                )}
              </div>
              <div className="bg-rose-500/10 p-3 rounded-xl border border-rose-500/20 text-center">
                <span className="text-[10px] font-black uppercase text-rose-400 block mb-1">Saldo a Cobrar</span>
                <span className="text-sm sm:text-base font-black text-rose-300 block">R$ {formatMoney(approvalModalOrder.restante)}</span>
                {approvalModalOrder.formaRestante && parseCurrency(approvalModalOrder.restante) > 0 && (
                  <span className="text-[9px] font-black uppercase text-amber-300 mt-0.5 block">{approvalModalOrder.formaRestante}</span>
                )}
              </div>
            </div>

            {/* Condições de Pagamento e Saldo a Faturar */}
            <div className="space-y-1.5 bg-white/[0.02] p-3.5 rounded-xl border border-white/5 text-xs">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                Forma de Pagamento:
              </span>
              <p className="text-slate-200 font-bold whitespace-pre-wrap leading-relaxed font-mono">
                {approvalModalOrder.formasPagamentoLimpa || cleanPaymentMethodForOS(approvalModalOrder.formasPagamento) || "Não especificado na abertura."}
              </p>

              {parseCurrency(approvalModalOrder.restante) > 0 ? (
                <div className="mt-2 pt-2 border-t border-white/10 text-[11px] text-amber-300 font-medium">
                  ℹ️ O saldo de <strong className="text-white">R$ {formatMoney(approvalModalOrder.restante)}</strong>{approvalModalOrder.formaRestante ? ` (${approvalModalOrder.formaRestante})` : ''} será lançado a receber no Financeiro (Contas a Receber).
                </div>
              ) : (
                <div className="mt-2 pt-2 border-t border-white/10 text-[11px] text-emerald-400 font-medium">
                  ✅ OS quitada integralmente no ato (sem duplicatas pendentes).
                </div>
              )}
            </div>

            {/* Aviso informativo de liberação */}
            <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-300 text-[11px] flex items-center gap-2">
              <Sparkles size={16} className="text-sky-400 shrink-0" />
              <span>
                Ao confirmar, o sistema gerará as duplicatas em <strong>Contas a Receber</strong>, atualizará a ficha financeira do cliente e liberará a OS para a <strong>Montagem dos Óculos</strong>.
              </span>
            </div>

            {/* Ações */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  disabled={isApproving}
                  onClick={() => handleRejectOS(approvalModalOrder)}
                  className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold transition-all flex items-center justify-center gap-1.5"
                >
                  <XCircle size={15} />
                  <span>Recusar</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenAuditModal(approvalModalOrder)}
                  className="px-3.5 py-2.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-300 text-xs font-bold transition-all flex items-center justify-center gap-1.5"
                  title="Conferir Dados Cadastrais do Cliente, Responsável e Documentos"
                >
                  <FileText size={15} />
                  <span>Conferir Docs</span>
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = approvalModalOrder;
                      handleOpenAdjustmentModal(target);
                    }}
                    className="px-3.5 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-bold transition-all flex items-center justify-center gap-1.5"
                    title="Solicitar Ajuste na OS e Marcar como Pendente (Amarelo 🟡)"
                  >
                    <AlertTriangle size={15} className="text-amber-400" />
                    <span>Ajuste (Amarelo 🟡)</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  disabled={isApproving}
                  onClick={() => setApprovalModalOrder(null)}
                  className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold transition-all"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  disabled={isApproving}
                  onClick={() => handleConfirmApproval(approvalModalOrder)}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-sky-500 hover:from-emerald-400 hover:to-sky-400 text-white text-xs font-black shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-50"
                >
                  {isApproving ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" />
                      <span>Processando...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={16} />
                      <span>Confirmar Pagamento & Liberar</span>
                    </>
                  )}
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ─── MODAL DE SOLICITAÇÃO DE AJUSTE (SEMÁFORO AMARELO 🟡) - ADMIN ONLY ─── */}
      {adjustmentModalOrder && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="bg-[#0f172a] border border-amber-500/40 rounded-3xl p-5 sm:p-8 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl space-y-5 animate-in zoom-in-95 duration-200 relative erp-scroll">
            
            {/* Cabeçalho */}
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                  <AlertTriangle size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-white flex items-center gap-2">
                    Solicitar Ajuste na OS
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-black">Amarelo 🟡</span>
                  </h3>
                  <p className="text-xs text-slate-400 font-mono">
                    OS #{adjustmentModalOrder.osNumber} · {adjustmentModalOrder.clientName} · Unidade {adjustmentModalOrder.unit}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdjustmentModalOrder(null)}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all"
              >
                <X size={18} />
              </button>
            </div>

            {/* Instrução */}
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs">
              <p className="font-bold">
                ⚠️ Marque os itens que necessitam de correção para que a OS fique correta e apta para montagem. A OS ficará com o semáforo na cor <strong>Amarela (Pendente de Correção)</strong>.
              </p>
            </div>

            {/* Checkboxes de Ajuste (Lista Gerenciável: Adicionar Novo e Deletar) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  Itens a Ajustar / Regularizar:
                </label>
                <span className="text-[10px] text-slate-500 font-bold">
                  {adjustmentOptions.length} opções
                </span>
              </div>

              {/* Campo + Botão para Adicionar Novo Ajuste */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newAdjustmentItemText}
                  onChange={e => setNewAdjustmentItemText(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddAdjustmentOption();
                    }
                  }}
                  placeholder="Digitar novo motivo de ajuste..."
                  className="flex-1 bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
                />
                <button
                  type="button"
                  onClick={handleAddAdjustmentOption}
                  className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 font-black text-xs flex items-center gap-1.5 transition-all shrink-0 active:scale-95"
                  title="Adicionar novo ajuste à lista"
                >
                  <Plus size={14} />
                  <span>Novo Ajuste</span>
                </button>
              </div>

              {adjustmentOptionFeedback && (
                <p className="text-[11px] font-bold text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5">
                  {adjustmentOptionFeedback}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {(() => {
                  const combinedOptions = [
                    ...adjustmentOptions,
                    ...selectedAdjustmentItems.filter(
                      sel => !adjustmentOptions.some(opt => opt.toLowerCase() === String(sel).toLowerCase())
                    )
                  ];
                  return combinedOptions.map((itemLabel) => {
                    const isChecked = selectedAdjustmentItems.includes(itemLabel);
                    const isInSavedList = adjustmentOptions.some(opt => opt.toLowerCase() === String(itemLabel).toLowerCase());
                    return (
                      <div
                        key={itemLabel}
                        className={`flex items-center justify-between gap-1.5 p-2 rounded-xl border transition-all ${
                          isChecked
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-bold'
                            : 'bg-white/[0.02] border-white/10 text-slate-400 hover:bg-white/5'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleAdjustmentItem(itemLabel)}
                          className="flex items-center gap-2.5 text-left flex-1 min-w-0 py-0.5"
                        >
                          <div className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                            isChecked ? 'bg-amber-500 border-amber-400 text-slate-950' : 'border-slate-500'
                          }`}>
                            {isChecked && <Check size={12} strokeWidth={3} />}
                          </div>
                          <span className="text-[11px] leading-tight break-words">{itemLabel}</span>
                        </button>
                        {isInSavedList && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteAdjustmentOption(itemLabel);
                            }}
                            className="p-1.5 rounded-lg text-rose-400/80 hover:text-white hover:bg-rose-500/80 transition-all shrink-0"
                            title={`Deletar "${itemLabel}" da lista de ajustes`}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
            </div>

            {/* Observações / Descrição detalhada */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                Observações e Instruções da Administração:
              </label>
              <textarea
                rows={3}
                value={adjustmentReasonText}
                onChange={e => setAdjustmentReasonText(e.target.value)}
                placeholder="Ex: Foto do RG está cortada/ilegível. Favor solicitar novo documento ao cliente e anexar no cadastro."
                className="w-full bg-black/40 border border-white/10 rounded-xl p-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50 resize-none font-sans"
              />
            </div>

            {/* Ações */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={isSavingAdjustment}
                onClick={() => setAdjustmentModalOrder(null)}
                className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold transition-all"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSavingAdjustment}
                onClick={handleSaveAdjustment}
                className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/25 flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50"
              >
                {isSavingAdjustment ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    <span>Salvando...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={16} />
                    <span>Salvar e Marcar Amarelo 🟡</span>
                  </>
                )}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ─── MODAL DE CONFERÊNCIA DE DADOS DO CLIENTE, RESPONSÁVEL & DOCUMENTOS ─── */}
      {auditModalOrder && (() => {
        const auditClient = auditModalOrder.clientData || 
          auditModalOrder.matchedClient || 
          clientsData.find(c => isSameClient(c, {
            'Nome Completo': auditModalOrder.clientName,
            'WhatsApp': auditModalOrder.clientPhone,
            'CPF / CNPJ': auditModalOrder.clientCPF,
            id: auditModalOrder.raw?.CLIENTE_ID,
            CLIENTE_ID: auditModalOrder.raw?.CLIENTE_ID
          })) || auditModalOrder.raw || {};

        const resolvedAuditResp = resolveDistinctResponsible(auditModalOrder, auditClient);
        const auditRespName = resolvedAuditResp.respName;
        const auditRespCpf = resolvedAuditResp.respCpf;
        const hasResp = Boolean(auditRespName);
        const auditRespRg = auditClient['Responsável RG'] || auditClient['RESPONSAVEL_RG'] || auditClient['RG do Responsável'] || auditClient['RG Responsável'] || auditClient['rgResponsavel'] || auditModalOrder.raw?.['RESPONSAVEL_RG'] || auditModalOrder.raw?.['RG_RESPONSAVEL'] || '';
        const auditRespParentesco = auditClient['Parentesco do Responsável'] || auditClient['Parentesco com o Responsável'] || auditClient['parentescoResponsavel'] || auditClient['RESPONSAVEL_PARENTESCO'] || auditModalOrder.raw?.['PARENTESCO_RESPONSAVEL'] || '';
        const auditRespPhoneRaw = auditClient['Responsável WhatsApp'] || auditClient['RESPONSAVEL_WHATSAPP'] || auditClient['RESPONSAVEL_TELEFONE'] || auditClient['Telefone Responsável'] || auditClient['Telefone do Responsável'] || auditClient['telefoneResponsavel'] || auditClient['WhatsApp do Responsável'] || auditModalOrder.raw?.['TEL_RESPONSAVEL'] || auditModalOrder.raw?.['RESPONSAVEL_WHATSAPP'] || '';
        const auditRespAddrParts = [
          auditClient['Responsável Rua'] || auditClient['RESPONSAVEL_RUA'] || '',
          auditClient['Responsável Número'] || auditClient['RESPONSAVEL_NUMERO'] ? `Nº ${auditClient['Responsável Número'] || auditClient['RESPONSAVEL_NUMERO']}` : '',
          auditClient['Responsável Bairro'] || auditClient['RESPONSAVEL_BAIRRO'] || '',
          auditClient['Responsável Cidade'] || auditClient['RESPONSAVEL_CIDADE'] || '',
          auditClient['Responsável CEP'] || auditClient['RESPONSAVEL_CEP'] ? `CEP: ${auditClient['Responsável CEP'] || auditClient['RESPONSAVEL_CEP']}` : ''
        ].filter(Boolean);
        const auditRespAddress = auditClient['Endereço do Responsável'] || auditClient['enderecoResponsavel'] || auditRespAddrParts.join(' · ') || 'Mesmo endereço do titular';

        const auditCliRua = auditClient['Endereço'] || auditClient['ENDEREÇO'] || auditClient['ENDERECO'] || auditClient['Rua'] || auditClient['RUA'] || auditClient['LOGRADOURO'] || '';
        const auditCliNum = auditClient['Número'] || auditClient['NUMERO'] || auditClient['Numero'] || 'S/N';
        const auditCliBairro = auditClient['Bairro'] || auditClient['BAIRRO'] || '';
        const auditCliCidade = auditClient['Cidade'] || auditClient['CIDADE'] || '';
        const auditCliCep = auditClient['CEP'] || auditClient['Cep'] || '';
        const auditCliRef1Name = auditClient['Nome Referência 1'] || auditClient['Nome Referencia 1'] || auditClient['Nome Ref. 1'] || auditClient['NOME_REF_1'] || '';
        const auditCliRef1Phone = auditClient['Telefone Referência 1'] || auditClient['Telefone Referencia 1'] || auditClient['Referência 1'] || auditClient['Ref. 1'] || auditClient['REF_1'] || auditClient['TELEFONE_REF_1'] || '';
        const auditCliRef1Kin = auditClient['Parentesco Referência 1'] || auditClient['Parentesco Referencia 1'] || auditClient['Parentesco Ref. 1'] || auditClient['Parentesco 1'] || auditClient['PARENTESCO_1'] || '';
        const auditCliRef2Name = auditClient['Nome Referência 2'] || auditClient['Nome Referencia 2'] || auditClient['Nome Ref. 2'] || auditClient['NOME_REF_2'] || '';
        const auditCliRef2Phone = auditClient['Telefone Referência 2'] || auditClient['Telefone Referencia 2'] || auditClient['Referência 2'] || auditClient['Ref. 2'] || auditClient['REF_2'] || auditClient['TELEFONE_REF_2'] || '';
        const auditCliRef2Kin = auditClient['Parentesco Referência 2'] || auditClient['Parentesco Referencia 2'] || auditClient['Parentesco Ref. 2'] || auditClient['Parentesco 2'] || auditClient['PARENTESCO_2'] || '';

        const docCliente = auditClient['Foto Documento Cliente'] || auditClient['fotoDocumentoCliente'] || auditModalOrder.raw?.['Foto Documento Cliente'] || auditModalOrder.raw?.['FOTO_DOCUMENTO_CLIENTE'] || '';
        const compCliente = auditClient['Foto Comprovante Residência Cliente'] || auditClient['fotoComprovanteResidenciaCliente'] || auditModalOrder.raw?.['Foto Comprovante Residência Cliente'] || auditModalOrder.raw?.['FOTO_COMPROVANTE_CLIENTE'] || '';
        const docResp = auditClient['Foto Documento Responsável'] || auditClient['fotoDocumentoResponsavel'] || auditModalOrder.raw?.['Foto Documento Responsável'] || auditModalOrder.raw?.['FOTO_DOCUMENTO_RESPONSAVEL'] || '';
        const compResp = auditClient['Foto Comprovante Residência Responsável'] || auditClient['fotoComprovanteResidenciaResponsavel'] || auditModalOrder.raw?.['Foto Comprovante Residência Responsável'] || auditModalOrder.raw?.['FOTO_COMPROVANTE_RESPONSAVEL'] || '';
        const fotoReceita =
          auditModalOrder.raw?.['RECEITA_FOTO'] ||
          auditModalOrder.raw?.['FOTO_RECEITA'] ||
          auditModalOrder.raw?.['Foto da Receita'] ||
          auditModalOrder.raw?.['fotoReceita'] ||
          auditClient['Foto da Receita'] ||
          auditClient['RECEITA_FOTO'] ||
          auditClient['FOTO_RECEITA'] ||
          auditClient['fotoReceita'] ||
          '';

        const clientCleanPhone = String(auditClient['WhatsApp'] || auditClient['TELEFONE'] || auditModalOrder.clientPhone || '').replace(/\D/g, '');
        const respCleanPhone = String(auditRespPhoneRaw).replace(/\D/g, '');

        return (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
            <div className="bg-[#0b1120] border border-indigo-500/40 rounded-3xl p-5 sm:p-7 max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-2xl space-y-5 animate-in zoom-in-95 duration-200 relative erp-scroll">
              
              {/* Cabeçalho */}
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
                    <ShieldCheck size={22} />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-white flex items-center gap-2">
                      Conferência de Dados Cadastrais & Documentos
                    </h3>
                    <p className="text-xs text-slate-400 font-mono">
                      OS #{auditModalOrder.osNumber} · Unidade {auditModalOrder.unit}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAuditModalOrder(null)}
                  className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Grid 2 Colunas: Cliente (Titular) e Responsável */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                
                {/* Card 1: Cliente Titular */}
                <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between pb-2 border-b border-white/10">
                    <span className="text-[11px] font-black uppercase text-pink-400 flex items-center gap-1.5">
                      <User size={14} /> Cliente Titular
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-300 font-bold">
                      Titular da Compra
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase font-bold block">Nome Completo:</span>
                      <span className="text-white font-black text-sm">{auditClient['Nome Completo'] || auditModalOrder.clientName}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase font-bold block">CPF:</span>
                        <span className="text-slate-200 font-mono font-bold">{formatCPF_CNPJ(auditClient['CPF / CNPJ'] || auditClient['CPF'] || auditModalOrder.clientCPF) || '—'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase font-bold block">RG:</span>
                        <span className="text-slate-200 font-mono">{auditClient['RG'] || auditClient['rg'] || '—'}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase font-bold block">Nascimento:</span>
                        <span className="text-slate-200">{formatDate(auditClient['Data de Nascimento'] || auditClient['dataNascimento'] || auditClient['Nascimento'])}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase font-bold block">WhatsApp / Telefone:</span>
                        {clientCleanPhone ? (
                          <a
                            href={`https://wa.me/55${clientCleanPhone}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-400 hover:text-emerald-300 font-bold flex items-center gap-1"
                          >
                            <MessageCircle size={12} />
                            <span>{auditClient['WhatsApp'] || auditClient['TELEFONE'] || auditModalOrder.clientPhone}</span>
                          </a>
                        ) : (
                          <span className="text-slate-400">Não informado</span>
                        )}
                      </div>
                    </div>

                    {/* Redes Sociais do Titular */}
                    <div className="pt-2 border-t border-white/5 space-y-1">
                      <span className="text-[10px] text-pink-400 uppercase font-black flex items-center gap-1.5">
                        <InstagramIcon size={12} className="text-pink-400" /> Redes Sociais do Cliente:
                      </span>
                      <SocialMediaButtons
                        client={auditClient}
                        variant="pills"
                      />
                    </div>

                    <div className="pt-2 border-t border-white/5">
                      <span className="text-[10px] text-slate-400 uppercase font-bold block">Endereço Residencial:</span>
                      <p className="text-slate-300 leading-relaxed">
                        {auditCliRua ? (
                          <>
                            {auditCliRua}, Nº {auditCliNum}
                            {auditCliBairro ? ` · ${auditCliBairro}` : ''}
                            {auditCliCidade ? ` · ${auditCliCidade}` : ''}
                            {auditCliCep ? ` · CEP: ${auditCliCep}` : ''}
                            {auditClient['Complemento'] ? ` (${auditClient['Complemento']})` : ''}
                          </>
                        ) : (
                          <span className="text-slate-500 italic">Endereço não cadastrado</span>
                        )}
                      </p>
                    </div>

                    {/* Referências do Titular */}
                    {(auditCliRef1Name || auditCliRef1Phone || auditCliRef2Name || auditCliRef2Phone) && (
                      <div className="pt-2 border-t border-white/5 space-y-1">
                        <span className="text-[10px] text-slate-400 uppercase font-bold block">Contatos de Referência:</span>
                        {(auditCliRef1Name || auditCliRef1Phone) && (
                          <p className="text-slate-300 text-[11px]">
                            1. <strong>{auditCliRef1Name || 'Referência'}</strong> ({auditCliRef1Kin || 'Ref'}) - {auditCliRef1Phone || '—'}
                          </p>
                        )}
                        {(auditCliRef2Name || auditCliRef2Phone) && (
                          <p className="text-slate-300 text-[11px]">
                            2. <strong>{auditCliRef2Name || 'Referência'}</strong> ({auditCliRef2Kin || 'Ref'}) - {auditCliRef2Phone || '—'}
                          </p>
                        )}
                      </div>
                    )}

                  </div>
                </div>

                {/* Card 2: Responsável Legal / Financeiro */}
                <div className={`border rounded-2xl p-4 space-y-2.5 text-xs ${
                  hasResp 
                    ? 'bg-white/[0.03] border-indigo-500/30' 
                    : 'bg-white/[0.01] border-white/5 opacity-80'
                }`}>
                  <div className="flex items-center justify-between pb-2 border-b border-white/10">
                    <span className="text-[11px] font-black uppercase text-indigo-400 flex items-center gap-1.5">
                      <User size={14} /> Responsável Legal / Financeiro
                    </span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full border font-bold ${
                      hasResp 
                        ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300' 
                        : 'bg-white/5 border-white/10 text-slate-400'
                    }`}>
                      {hasResp ? 'Possui Responsável' : 'Sem Responsável Adicional'}
                    </span>
                  </div>

                  {hasResp ? (
                    <div className="space-y-1.5">
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase font-bold block">Nome do Responsável:</span>
                        <span className="text-white font-black text-sm">
                          {auditRespName}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">CPF:</span>
                          <span className="text-slate-200 font-mono font-bold">
                            {formatCPF_CNPJ(auditRespCpf) || '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">RG:</span>
                          <span className="text-slate-200 font-mono">
                            {auditRespRg || '—'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Parentesco / Relação:</span>
                          <span className="text-slate-200 font-bold">
                            {auditRespParentesco || '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">WhatsApp / Telefone:</span>
                          {respCleanPhone ? (
                            <a
                              href={`https://wa.me/55${respCleanPhone}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-emerald-400 hover:text-emerald-300 font-bold flex items-center gap-1"
                            >
                              <MessageCircle size={12} />
                              <span>{auditRespPhoneRaw}</span>
                            </a>
                          ) : (
                            <span className="text-slate-400">Não informado</span>
                          )}
                        </div>
                      </div>

                      {/* Redes Sociais do Responsável */}
                      <div className="pt-2 border-t border-white/5 space-y-1">
                        <span className="text-[10px] text-indigo-400 uppercase font-black flex items-center gap-1.5">
                          <InstagramIcon size={12} className="text-indigo-400" /> Redes Sociais do Responsável:
                        </span>
                        <SocialMediaButtons
                          client={{
                            'Nome Completo': auditRespName,
                            'Instagram': auditClient['Responsável Instagram'] || auditClient['RESPONSAVEL_INSTAGRAM'] || auditModalOrder.responsavelInstagram,
                            'Facebook': auditClient['Responsável Facebook'] || auditClient['RESPONSAVEL_FACEBOOK'] || auditModalOrder.responsavelFacebook,
                            'TikTok': auditClient['Responsável TikTok'] || auditClient['RESPONSAVEL_TIKTOK'] || auditModalOrder.responsavelTiktok,
                            'WhatsApp': auditRespPhoneRaw
                          }}
                          variant="pills"
                        />
                      </div>

                      <div className="pt-2 border-t border-white/5">
                        <span className="text-[10px] text-slate-400 uppercase font-bold block">Endereço do Responsável:</span>
                        <p className="text-slate-300 leading-relaxed">
                          {auditRespAddress}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl bg-white/[0.02] border border-white/5 text-center space-y-1">
                      <p className="text-slate-400 font-medium">
                        O próprio cliente é o titular financeiro e legal desta compra.
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Não foi indicado fiador ou responsável legal adicional no cadastro.
                      </p>
                    </div>
                  )}
                </div>

              </div>

              {/* Seção 3: Documentos Anexados & Comprovantes */}
              <div className="space-y-3 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <FileText size={15} className="text-amber-400" />
                    <span>Documentos & Comprovantes Anexados</span>
                  </h4>
                  <span className="text-[10px] text-slate-400">
                    Clique na imagem para visualizar em alta resolução
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  
                  {/* Doc 1: Documento Titular */}
                  <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-3 flex flex-col justify-between space-y-2">
                    <div>
                      <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">Doc. Titular (RG/CPF)</span>
                      {docCliente ? (
                        <div 
                          onClick={() => setAuditImagePreview({ title: `Documento do Titular - ${auditClient['Nome Completo'] || auditModalOrder.clientName}`, url: docCliente })}
                          className="h-28 rounded-xl bg-black/40 border border-emerald-500/30 overflow-hidden cursor-pointer relative group flex items-center justify-center"
                        >
                          {docCliente.startsWith('data:application/pdf') || docCliente.toLowerCase().endsWith('.pdf') ? (
                            <FileText size={36} className="text-emerald-400" />
                          ) : (
                            <img src={docCliente} alt="Doc Titular" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                          )}
                          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold gap-1">
                            <Eye size={14} /> Ampliar
                          </div>
                        </div>
                      ) : (
                        <div className="h-28 rounded-xl bg-white/[0.02] border border-dashed border-rose-500/40 flex flex-col items-center justify-center p-2 text-center text-rose-400">
                          <XCircle size={22} className="mb-1" />
                          <span className="text-[10px] font-bold">Não Anexado</span>
                        </div>
                      )}
                    </div>
                    <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full text-center block ${
                      docCliente ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                    }`}>
                      {docCliente ? '✅ Anexado' : '⚠️ Pendente'}
                    </span>
                  </div>

                  {/* Doc 2: Comprovante Residência Titular */}
                  <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-3 flex flex-col justify-between space-y-2">
                    <div>
                      <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">Comp. Residência</span>
                      {compCliente ? (
                        <div 
                          onClick={() => setAuditImagePreview({ title: `Comprovante de Residência - ${auditClient['Nome Completo'] || auditModalOrder.clientName}`, url: compCliente })}
                          className="h-28 rounded-xl bg-black/40 border border-emerald-500/30 overflow-hidden cursor-pointer relative group flex items-center justify-center"
                        >
                          {compCliente.startsWith('data:application/pdf') || compCliente.toLowerCase().endsWith('.pdf') ? (
                            <FileText size={36} className="text-emerald-400" />
                          ) : (
                            <img src={compCliente} alt="Comp Residência" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                          )}
                          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold gap-1">
                            <Eye size={14} /> Ampliar
                          </div>
                        </div>
                      ) : (
                        <div className="h-28 rounded-xl bg-white/[0.02] border border-dashed border-rose-500/40 flex flex-col items-center justify-center p-2 text-center text-rose-400">
                          <XCircle size={22} className="mb-1" />
                          <span className="text-[10px] font-bold">Não Anexado</span>
                        </div>
                      )}
                    </div>
                    <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full text-center block ${
                      compCliente ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                    }`}>
                      {compCliente ? '✅ Anexado' : '⚠️ Pendente'}
                    </span>
                  </div>

                  {/* Doc 3: Documento Responsável */}
                  <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-3 flex flex-col justify-between space-y-2">
                    <div>
                      <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">Doc. Responsável</span>
                      {docResp ? (
                        <div 
                          onClick={() => setAuditImagePreview({ title: 'Documento do Responsável', url: docResp })}
                          className="h-28 rounded-xl bg-black/40 border border-emerald-500/30 overflow-hidden cursor-pointer relative group flex items-center justify-center"
                        >
                          {docResp.startsWith('data:application/pdf') || docResp.toLowerCase().endsWith('.pdf') ? (
                            <FileText size={36} className="text-emerald-400" />
                          ) : (
                            <img src={docResp} alt="Doc Responsável" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                          )}
                          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold gap-1">
                            <Eye size={14} /> Ampliar
                          </div>
                        </div>
                      ) : (
                        <div className="h-28 rounded-xl bg-white/[0.02] border border-dashed border-white/10 flex flex-col items-center justify-center p-2 text-center text-slate-500">
                          <span className="text-[10px] font-bold">{hasResp ? 'Não Anexado' : 'Não se aplica'}</span>
                        </div>
                      )}
                    </div>
                    <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full text-center block ${
                      docResp ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : hasResp ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30' : 'bg-white/5 text-slate-500'
                    }`}>
                      {docResp ? '✅ Anexado' : hasResp ? '⚠️ Pendente' : '—'}
                    </span>
                  </div>

                  {/* Doc 4: Comprovante Responsável */}
                  <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-3 flex flex-col justify-between space-y-2">
                    <div>
                      <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">Comp. Responsável</span>
                      {compResp ? (
                        <div 
                          onClick={() => setAuditImagePreview({ title: 'Comprovante do Responsável', url: compResp })}
                          className="h-28 rounded-xl bg-black/40 border border-emerald-500/30 overflow-hidden cursor-pointer relative group flex items-center justify-center"
                        >
                          {compResp.startsWith('data:application/pdf') || compResp.toLowerCase().endsWith('.pdf') ? (
                            <FileText size={36} className="text-emerald-400" />
                          ) : (
                            <img src={compResp} alt="Comp Responsável" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                          )}
                          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold gap-1">
                            <Eye size={14} /> Ampliar
                          </div>
                        </div>
                      ) : (
                        <div className="h-28 rounded-xl bg-white/[0.02] border border-dashed border-white/10 flex flex-col items-center justify-center p-2 text-center text-slate-500">
                          <span className="text-[10px] font-bold">{hasResp ? 'Não Anexado' : 'Não se aplica'}</span>
                        </div>
                      )}
                    </div>
                    <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full text-center block ${
                      compResp ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : hasResp ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30' : 'bg-white/5 text-slate-500'
                    }`}>
                      {compResp ? '✅ Anexado' : hasResp ? '⚠️ Pendente' : '—'}
                    </span>
                  </div>

                  {/* Doc 5: Receita Médica */}
                  <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-3 flex flex-col justify-between space-y-2">
                    <input
                      ref={auditReceitaInputRef}
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={(e) => handleAuditReceitaFileChange(e, auditModalOrder, auditClient)}
                      className="hidden"
                      disabled={isUploadingReceita}
                    />
                    <div>
                      <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">Receita Médica</span>
                      {fotoReceita ? (
                        <div 
                          onClick={() => setAuditImagePreview({ title: `Receita Médica - OS #${auditModalOrder.osNumber}`, url: fotoReceita })}
                          className="h-28 rounded-xl bg-black/40 border border-emerald-500/30 overflow-hidden cursor-pointer relative group flex items-center justify-center"
                        >
                          {fotoReceita.startsWith('data:application/pdf') || fotoReceita.toLowerCase().endsWith('.pdf') ? (
                            <FileText size={36} className="text-emerald-400" />
                          ) : (
                            <img src={fotoReceita} alt="Receita Médica" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                          )}
                          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold gap-1">
                            <Eye size={14} /> Ampliar
                          </div>
                        </div>
                      ) : (
                        <div
                          onClick={() => !isUploadingReceita && auditReceitaInputRef.current?.click()}
                          className="h-28 rounded-xl bg-amber-500/5 hover:bg-amber-500/10 border border-dashed border-amber-500/40 hover:border-amber-400/70 flex flex-col items-center justify-center p-2 text-center text-amber-300 cursor-pointer transition-all"
                          title="Clique para anexar foto ou PDF da receita médica"
                        >
                          <Upload size={20} className="mb-1 text-amber-400" />
                          <span className="text-[10px] font-bold leading-tight">
                            {isUploadingReceita ? 'Enviando...' : 'Anexar Receita'}
                          </span>
                          <span className="text-[8px] text-slate-400 mt-0.5">JPG, PNG ou PDF</span>
                        </div>
                      )}
                    </div>
                    {fotoReceita ? (
                      <div className="space-y-1.5">
                        <span className="text-[9px] font-bold px-2 py-0.5 rounded-full text-center block bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          ✅ Anexada
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isUploadingReceita}
                            onClick={() => auditReceitaInputRef.current?.click()}
                            className="flex-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-[9px] font-bold transition-all flex items-center justify-center gap-1"
                            title="Trocar arquivo da receita"
                          >
                            <Upload size={10} /> {isUploadingReceita ? '...' : 'Trocar'}
                          </button>
                          <button
                            type="button"
                            disabled={isUploadingReceita}
                            onClick={() => handleAuditReceitaRemove(auditModalOrder, auditClient)}
                            className="px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-400 text-[9px] font-bold transition-all flex items-center justify-center"
                            title="Remover receita anexada"
                          >
                            <Trash2 size={10} />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isUploadingReceita}
                        onClick={() => auditReceitaInputRef.current?.click()}
                        className="w-full text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 transition-all flex items-center justify-center gap-1"
                      >
                        <Upload size={10} /> {isUploadingReceita ? 'Salvando...' : 'Anexar'}
                      </button>
                    )}
                  </div>

                </div>
              </div>

              {/* Ações do Rodapé */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setAuditModalOrder(null)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold transition-all w-full sm:w-auto"
                >
                  Fechar Conferência
                </button>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = auditModalOrder;
                        setAuditModalOrder(null);
                        handleOpenAdjustmentModal(target);
                      }}
                      className="px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-bold transition-all flex items-center gap-1.5 active:scale-95"
                    >
                      <AlertTriangle size={15} className="text-amber-400" />
                      <span>Solicitar Ajuste (Amarelo 🟡)</span>
                    </button>
                  )}

                  {!isVendedor && (auditModalOrder.status === 'Aguardando Confirmação' || auditModalOrder.status === 'Pendente de Correção' || auditModalOrder.status === 'Ajustada / Editada' || auditModalOrder.corSemaforo === 'Roxo') && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = auditModalOrder;
                        setAuditModalOrder(null);
                        setApprovalModalOrder(target);
                      }}
                      className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-sky-500 hover:from-emerald-400 hover:to-sky-400 text-white font-black text-xs shadow-lg transition-all flex items-center gap-1.5 active:scale-95"
                    >
                      <ShieldCheck size={16} />
                      <span>Aprovar / Liberar OS</span>
                    </button>
                  )}
                </div>
              </div>

            </div>
          </div>
        );
      })()}

      {/* ─── MODAL LIGHTBOX DE VISUALIZAÇÃO DE IMAGEM/DOCUMENTO EM ALTA RESOLUÇÃO ─── */}
      {auditImagePreview && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/95 backdrop-blur-lg animate-in fade-in duration-150">
          <div className="relative max-w-4xl w-full max-h-[92vh] flex flex-col items-center justify-center">
            <div className="flex items-center justify-between w-full mb-3 text-white">
              <span className="font-bold text-sm truncate max-w-lg">{auditImagePreview.title || 'Visualização do Documento'}</span>
              <button
                type="button"
                onClick={() => setAuditImagePreview(null)}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-all"
              >
                <X size={20} />
              </button>
            </div>
            {auditImagePreview.url?.startsWith('data:application/pdf') || auditImagePreview.url?.toLowerCase().endsWith('.pdf') ? (
              <iframe
                src={auditImagePreview.url}
                title="Documento PDF"
                className="w-full h-[75vh] rounded-2xl border border-white/20"
              />
            ) : (
              <img
                src={auditImagePreview.url}
                alt="Documento"
                className="max-h-[78vh] max-w-full object-contain rounded-2xl border border-white/10 shadow-2xl"
              />
            )}
          </div>
        </div>
      )}

      {/* Toast de Notificação */}
      {successToast && (
        <div className="fixed bottom-6 right-6 z-[99999] p-4 rounded-2xl bg-emerald-500 text-slate-950 font-black text-xs shadow-2xl flex items-center gap-3 animate-in slide-in-from-bottom duration-200">
          <CheckCircle2 size={20} className="shrink-0" />
          <span>{successToast}</span>
        </div>
      )}

      {/* ─── MODAL DE GESTÃO DE ENTREGA & BAIXA AO CLIENTE (SOMENTE ADMIN) ─── */}
      {deliveryModalOrder && isAdmin && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#0f172a] border border-emerald-500/30 rounded-3xl p-5 sm:p-8 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-200 erp-scroll">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-lg shadow-emerald-500/20">
                  <PackageCheck size={22} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-black text-white">
                      {deliveryModalMode === 'complete' ? 'Baixa de Entrega ao Cliente' : 'Gestão de Entrega'}
                    </h3>
                    <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                      Admin
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 font-mono">Ordem de Serviço #{deliveryModalOrder.osNumber} · {deliveryModalOrder.unit}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeliveryModalOrder(null)}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all"
              >
                <X size={18} />
              </button>
            </div>

            {/* Informações do Cliente & Pedido */}
            <div className="bg-white/5 rounded-2xl p-4 border border-white/5 space-y-1.5 text-xs text-slate-300">
              <p><span className="text-slate-500 font-bold">Cliente:</span> <span className="text-white font-bold">{deliveryModalOrder.clientName}</span></p>
              <p><span className="text-slate-500 font-bold">Produto:</span> {deliveryModalOrder.product}</p>
              <p><span className="text-slate-500 font-bold">Valor Total:</span> <span className="text-emerald-400 font-bold">R$ {formatMoney(deliveryModalOrder.valorTotal)}</span></p>
              {parseCurrency(deliveryModalOrder.restante) > 0 && (
                <p>
                  <span className="text-rose-400 font-bold">Saldo Restante na Entrega:</span>{' '}
                  <span className="text-rose-400 font-black">R$ {formatMoney(deliveryModalOrder.restante)}</span>
                  {deliveryModalOrder.formaRestante && (
                    <span className="ml-1.5 text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      {deliveryModalOrder.formaRestante}
                    </span>
                  )}
                </p>
              )}
            </div>

            {/* Formulário de Gestão de Entrega */}
            <form onSubmit={handleConfirmDelivery} className="space-y-4">
              {/* Previsão de Entrega */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                    <Calendar size={14} /> Previsão de Entrega
                  </label>
                  {deliveryForecastInput && (
                    <button
                      type="button"
                      onClick={() => setDeliveryForecastInput('')}
                      className="text-[10px] font-bold text-slate-400 hover:text-rose-300"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  value={deliveryForecastInput}
                  onChange={e => setDeliveryForecastInput(e.target.value)}
                  className="w-full bg-black/40 border border-amber-500/30 rounded-xl px-4 py-2.5 text-sm text-white font-bold focus:outline-none focus:border-amber-400 shadow-inner"
                />
              </div>

              {/* Data de Chegada na Loja */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
                    <PackageCheck size={14} /> Data de Chegada (Loja)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDeliveryArrivalInput(new Date().toISOString().split('T')[0])}
                      className="text-[10px] font-bold text-cyan-300 hover:text-cyan-200 underline"
                    >
                      Hoje
                    </button>
                    {deliveryArrivalInput && (
                      <button
                        type="button"
                        onClick={() => setDeliveryArrivalInput('')}
                        className="text-[10px] font-bold text-slate-400 hover:text-rose-300"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="date"
                  value={deliveryArrivalInput}
                  onChange={e => setDeliveryArrivalInput(e.target.value)}
                  className="w-full bg-black/40 border border-cyan-500/40 rounded-xl px-4 py-2.5 text-sm text-white font-bold focus:outline-none focus:border-cyan-400 shadow-inner"
                />
                {deliveryArrivalInput && !deliveryDateInput && deliveryModalOrder.isConfirmed && ["No Laboratório", "Aguardando Lente", "Em Produção"].includes(deliveryModalOrder.status) && (
                  <label className="flex items-center gap-2 text-[11px] text-cyan-200 bg-cyan-500/10 border border-cyan-500/20 rounded-xl px-3 py-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deliveryAutoReadyOnArrival}
                      onChange={e => setDeliveryAutoReadyOnArrival(e.target.checked)}
                      className="accent-cyan-400"
                    />
                    <span>Alterar status automaticamente para <strong>Pronto para Retirada</strong></span>
                  </label>
                )}
              </div>

              {/* Data de Retirada pelo Cliente */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 size={14} /> Data de Retirada (Cliente)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDeliveryDateInput(new Date().toISOString().split('T')[0])}
                      className="text-[10px] font-bold text-emerald-300 hover:text-emerald-200 underline"
                    >
                      Hoje
                    </button>
                    {deliveryDateInput && deliveryModalMode !== 'complete' && (
                      <button
                        type="button"
                        onClick={() => setDeliveryDateInput('')}
                        className="text-[10px] font-bold text-slate-400 hover:text-rose-300"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="date"
                  required={deliveryModalMode === 'complete'}
                  value={deliveryDateInput}
                  onChange={e => setDeliveryDateInput(e.target.value)}
                  className="w-full bg-black/40 border border-emerald-500/40 rounded-xl px-4 py-2.5 text-sm text-white font-bold focus:outline-none focus:border-emerald-400 shadow-inner"
                />
                <p className="text-[10px] text-slate-400">
                  {deliveryDateInput
                    ? 'Ao salvar com Data de Retirada preenchida, a OS será marcada como Entregue (Verde).'
                    : 'Deixe em branco se o cliente ainda não retirou os óculos (permanece pendente de entrega).'}
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <User size={14} className="text-sky-400" /> Quem Retirou os Óculos?
                </label>
                <input
                  type="text"
                  placeholder="Ex: Próprio Cliente, Esposo(a), Mãe, etc."
                  value={deliveryReceiverInput}
                  onChange={e => setDeliveryReceiverInput(e.target.value)}
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-400">
                  Observações de Entrega (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Óculos ajustado, cliente satisfeito."
                  value={deliveryNotesInput}
                  onChange={e => setDeliveryNotesInput(e.target.value)}
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-white/20"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setDeliveryModalOrder(null)}
                  className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold transition-all"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black shadow-lg shadow-emerald-500/25 flex items-center gap-2 transition-all"
                >
                  <Check size={16} />
                  <span>{deliveryDateInput ? 'Confirmar Retirada & Entrega' : 'Salvar Gestão de Entrega'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Formulário Lab */}
      {labModalOrder && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
          <div className="bg-[#0f172a] border border-fuchsia-500/30 rounded-3xl p-5 sm:p-8 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-200 my-4 sm:my-8 erp-scroll">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-fuchsia-500/20 border border-fuchsia-500/30 flex items-center justify-center text-fuchsia-400 shadow-lg shadow-fuchsia-500/20">
                  <FlaskConical size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-white">Gerar OS de Laboratório</h3>
                  <p className="text-xs text-slate-400 font-mono">Ordem de Serviço #{labModalOrder.osNumber} · {labModalOrder.unit}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLabModalOrder(null)}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmLabPrint} className="space-y-4">
              {isVendedor && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-300 text-xs flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0 text-amber-400" />
                  <span>Modo de visualização e impressão: Vendedores não podem alterar dados técnicos diretamente na Gestão de OS.</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">Laboratório</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.LABORATORIO || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, LABORATORIO: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">Valor Total da Venda</label>
                  <div className="w-full bg-black/40 border border-emerald-500/30 rounded-xl px-4 py-2 text-sm text-emerald-400 font-mono font-black flex items-center justify-between">
                    <span>R$ {formatMoney(labModalOrder.valorTotal)}</span>
                    <span className="text-[10px] text-slate-400 font-normal">
                      Entrada: R$ {formatMoney(labModalOrder.valorEntrada)}
                    </span>
                  </div>
                </div>
              </div>

              <h4 className="text-sm font-bold text-white mt-4 border-b border-white/10 pb-2">Prescrição / Dioptria</h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">OD Esférico</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.OD_ESF || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, OD_ESF: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">OD Cilíndrico</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.OD_CIL || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, OD_CIL: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">OD Eixo</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.OD_EIXO || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, OD_EIXO: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">Adição (AD)</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.ADICAO || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, ADICAO: e.target.value})} className={`w-full bg-black/40 border border-emerald-500/30 rounded-xl px-3 py-2 text-sm text-emerald-400 font-bold focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-emerald-400'}`} />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">OE Esférico</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.OE_ESF || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, OE_ESF: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">OE Cilíndrico</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.OE_CIL || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, OE_CIL: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">OE Eixo</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.OE_EIXO || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, OE_EIXO: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
              </div>

              <h4 className="text-sm font-bold text-white mt-4 border-b border-white/10 pb-2">Medidas</h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">OD DNP</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.OD_DNP || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, OD_DNP: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">OE DNP</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.OE_DNP || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, OE_DNP: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">OD Altura</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.OD_ALT || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, OD_ALT: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">OE Altura</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.OE_ALT || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, OE_ALT: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
              </div>

              <h4 className="text-sm font-bold text-white mt-4 border-b border-white/10 pb-2">Dados da Armação</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">Ponte + Aro</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.PONTE_ARO || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, PONTE_ARO: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">Diagonal Maior</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.DIAGONAL_MAIOR || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, DIAGONAL_MAIOR: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">Altura Vertical</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.ALTURA_VERTICAL || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, ALTURA_VERTICAL: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">Ponte</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.PONTE || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, PONTE: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">Aro</label>
                  <input type="text" readOnly={isVendedor} value={labFormData.ARO || ''} onChange={e => !isVendedor && setLabFormData({...labFormData, ARO: e.target.value})} className={`w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none ${isVendedor ? 'opacity-80 cursor-default' : 'focus:border-fuchsia-400'}`} />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-5 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setLabModalOrder(null)}
                  className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold transition-all"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-xs font-black shadow-lg shadow-fuchsia-500/25 flex items-center gap-2 transition-all"
                >
                  <Printer size={16} /> {isVendedor ? 'Imprimir OS de Laboratório' : 'Salvar & Imprimir'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Componentes Invisíveis de Impressão */}
      {osDataForPrint && printClient && (
        <PrintableOS clientData={printClient} osData={osDataForPrint} />
      )}
      {osDataForLabPrint && printLabClient && (
        <PrintableLabOS clientData={printLabClient} osData={osDataForLabPrint} />
      )}
      {receiptPrintData && (
        <PrintableReceipt saleData={receiptPrintData} clientData={receiptPrintData?.clientData || {}} />
      )}

      {/* Modal de Confirmação de Exclusão de OS com Opção de Dívida */}
      {deleteModalData && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md">
          <div className="bg-slate-900 border border-rose-500/30 rounded-3xl p-6 max-w-lg w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-400">
                  <Trash2 size={22} />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">Exclusão de Ordem de Serviço</h3>
                  <p className="text-xs text-slate-400 font-mono">
                    OS #{deleteModalData.order?.osNumber} • {deleteModalData.order?.clientName || 'Cliente'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteModalData(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2 text-xs">
              <p className="font-bold text-slate-300">
                Resumo dos vínculos encontrados para esta OS:
              </p>
              <ul className="space-y-1 text-slate-400">
                <li className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                  Registro de Venda: <span className="text-white font-semibold">Remoção definitiva</span>
                </li>
                {deleteModalData.entities?.matchedInvoices?.length > 0 && (
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                    Contas a Receber: <span className="text-white font-semibold">{deleteModalData.entities.matchedInvoices.length} parcela(s)</span> (R$ {formatMoney(deleteModalData.entities.totalInvoicesValue)})
                  </li>
                )}
                {deleteModalData.entities?.matchedCashMovements?.length > 0 && (
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    Histórico de Caixa: <span className="text-white font-semibold">{deleteModalData.entities.matchedCashMovements.length} lançamento(s)</span> (R$ {formatMoney(deleteModalData.entities.totalCashMovementsValue)}) serão estornados
                  </li>
                )}
                {deleteModalData.entities?.stockItemsToRestore?.length > 0 && (
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                    Estoque: <span className="text-white font-semibold">{deleteModalData.entities.stockItemsToRestore.length} item(ns)</span> serão devolvidos
                  </li>
                )}
              </ul>
            </div>

            <div className="space-y-2.5">
              <label className="text-xs font-bold text-slate-200 block">
                O que fazer com as dívidas e parcelas desta OS?
              </label>
              
              <div
                onClick={() => setDeleteDebtChoice(true)}
                className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
                  deleteDebtChoice
                    ? 'bg-rose-500/15 border-rose-500/50 text-white shadow-lg shadow-rose-500/10'
                    : 'bg-white/[0.02] border-white/10 text-slate-400 hover:border-white/20'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    deleteDebtChoice ? 'border-rose-400 bg-rose-500' : 'border-slate-500'
                  }`}>
                    {deleteDebtChoice && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>
                  <div>
                    <p className="text-xs font-black text-rose-300">
                      🔴 Apagar a OS e ELIMINAR as dívidas
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                      Exclui as duplicatas do Contas a Receber e abate o valor do saldo devedor do cliente no cadastro.
                    </p>
                  </div>
                </div>
              </div>

              <div
                onClick={() => setDeleteDebtChoice(false)}
                className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
                  !deleteDebtChoice
                    ? 'bg-amber-500/15 border-amber-500/50 text-white shadow-lg shadow-amber-500/10'
                    : 'bg-white/[0.02] border-white/10 text-slate-400 hover:border-white/20'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    !deleteDebtChoice ? 'border-amber-400 bg-amber-500' : 'border-slate-500'
                  }`}>
                    {!deleteDebtChoice && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>
                  <div>
                    <p className="text-xs font-black text-amber-300">
                      🟡 Apagar a OS e MANTER as dívidas ativas
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                      Remove a OS da fila operacional/laboratório, mas preserva os boletos e o saldo para cobrança contínua.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setDeleteModalData(null)}
                disabled={isDeletingOS}
                className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold text-xs transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteOSModal}
                disabled={isDeletingOS}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-black text-xs shadow-lg shadow-rose-600/30 transition-all"
              >
                {isDeletingOS ? 'Excluindo...' : 'Confirmar Exclusão da OS'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Impressão de Etiquetas Térmicas (50x30mm) */}
      <PrintableLabelModal
        isOpen={Boolean(labelModalData)}
        onClose={() => setLabelModalData(null)}
        data={labelModalData}
        defaultType="envelope_lab"
      />

      {/* Modal de Edição de OS Completa diretamente na Gestão de OS */}
      {editingOrder && (
        <EditOSModal
          isOpen={Boolean(editingOrder)}
          onClose={() => setEditingOrder(null)}
          osData={editingOrder.raw || editingOrder}
          clientData={clientsData.find(c => isSameClient(c, editingOrder.raw || editingOrder)) || {
            'Nome Completo': editingOrder.titularClientName || editingOrder.clientName,
            'CPF / CNPJ': editingOrder.clientCPF,
            'WhatsApp': editingOrder.clientPhone
          }}
          currentUser={currentUser}
          salesData={salesData}
          onSave={handleSaveEditedOS}
        />
      )}
    </div>
  );
};

export default OSManagement;
