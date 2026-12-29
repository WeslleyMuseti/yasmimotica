import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
  X, User, Phone, MapPin, Calendar, CreditCard, ShoppingBag, PlusCircle, 
  AlertTriangle, CheckCircle, Activity, Edit2, ClipboardList, DollarSign, 
  AtSign, Trash2, Printer, Glasses, Home, Building2, Hash, Compass, Mail, 
  Sparkles, UserCheck, ArrowLeft, Save, Check, Users, ShieldCheck, FileText, Clock,
  Pencil, CheckCircle2, Paperclip, Upload, ExternalLink
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { SocialMediaButtons, InstagramIcon, FacebookIcon, TikTokIcon, WhatsAppIcon } from './SocialMediaButtons';
import PrintableOS from './PrintableOS';
import PrintableClientProfile from './PrintableClientProfile';
import PrintableReparcelamentoReceipt from './PrintableReparcelamentoReceipt';
import DocumentAttachmentInput from './DocumentAttachmentInput';
import EditOSModal from './EditOSModal';
import ReceiptModal from './ReceiptModal';
import { isSameClient } from '../firebaseSync';
import { syncOSPaymentDate, syncInstallmentPaymentDate } from '../dateSyncUtils';
import { isCashMovementMatchingOS, buildSyncedCashMovementFromSale } from '../cashShiftUtils';
import { 
  resolveOSUnit, 
  resolveOSFinancials,
  buildGeneralPaymentReceiptPayload,
  isInstallmentActuallyPaid,
  ensureInstallmentPaidStatus,
  resolveDistinctResponsible
} from '../reparcelamentoUtils';
import {
  buildSanitizedClientUpdate,
  checkClientDuplicate,
  extractClientEditFormValues,
  estimateFirestoreDocBytes,
  FIRESTORE_SAFE_DOC_BYTES
} from '../clientEditUtils';

const formatCPF_CNPJ = (val) => {
  if (!val) return 'Não informado';
  const clean = String(val).replace(/\D/g, '');
  if (clean.length === 11) {
    return clean.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }
  if (clean.length === 14) {
    return clean.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  }
  return String(val);
};

const formatRG = (val) => {
  if (!val) return 'Não informado';
  const clean = String(val).replace(/\D/g, '');
  if (clean.length === 9) {
    return clean.replace(/(\d{2})(\d{3})(\d{3})(\d{1})/, '$1.$2.$3-$4');
  }
  return String(val);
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

const ClientProfileModal = ({ 
  isOpen, 
  onClose, 
  clientData, 
  clientsData = [],
  clientHistory = [], 
  onUpdateStatus, 
  onUpdateClient,
  onAddPurchase, 
  onEditClick, 
  onGenerateOS, 
  onRegisterPayment, 
  onDeleteSale, 
  onDeleteClient, 
  currentUser, 
  data = {},
  receberData = [], 
  onUpdateRow,
  onAddRow,
  onDeleteRow,
  onUpdateSale
}) => {
  const [currentClient, setCurrentClient] = useState(clientData);
  const [isEditing, setIsEditing] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isAddingPurchase, setIsAddingPurchase] = useState(false);
  const [isRegisteringPayment, setIsRegisteringPayment] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentOS, setPaymentOS] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [paymentMethod, setPaymentMethod] = useState('Dinheiro');
  const [shouldPrintReceipt, setShouldPrintReceipt] = useState(true);
  const [confirmDeleteIndex, setConfirmDeleteIndex] = useState(null);
  const [osDataForPrint, setOsDataForPrint] = useState(null);
  const [isPrintingProfile, setIsPrintingProfile] = useState(false);
  const [editSuccessMessage, setEditSuccessMessage] = useState(false);

  // Impressão da ficha cadastral completa (dados pessoais + responsável legal)
  const handlePrintProfile = () => {
    setOsDataForPrint(null);
    setIsPrintingProfile(true);
    setTimeout(() => {
      window.print();
      setTimeout(() => setIsPrintingProfile(false), 1500);
    }, 250);
  };
  
  // Edição de Ordem de Serviço (OS) existente no perfil
  const [editingOS, setEditingOS] = useState(null);
  const [osSuccessMessage, setOsSuccessMessage] = useState(false);
  const [localHistory, setLocalHistory] = useState(clientHistory);
  const [receiptModalInvoice, setReceiptModalInvoice] = useState(null);
  const [localRegisteredPayments, setLocalRegisteredPayments] = useState([]);

  // Modal de Quitação de Parcela com Opção de Contar no Caixa e Meio de Pagamento
  const [settleModalInvoice, setSettleModalInvoice] = useState(null);
  const [settlePaymentDate, setSettlePaymentDate] = useState(() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  });
  const [settlePaymentMethod, setSettlePaymentMethod] = useState('Dinheiro');
  const [settleCountInCash, setSettleCountInCash] = useState(true);
  const [isSubmittingSettle, setIsSubmittingSettle] = useState(false);
  const [printReparcelamentoReceiptData, setPrintReparcelamentoReceiptData] = useState(null);

  // Modal de Exclusão de Venda / OS com Opção de Apagar ou Manter Dívida
  const [saleDeleteModalData, setSaleDeleteModalData] = useState(null);
  const [saleDeleteDebtChoice, setSaleDeleteDebtChoice] = useState(true);
  const [isDeletingSale, setIsDeletingSale] = useState(false);

  useEffect(() => {
    setLocalHistory(clientHistory);
  }, [clientHistory]);

  const handleSaveOS = async (updatedRow) => {
    // 1. Preserva o status/semáforo resolvido pelo EditOSModal (ou volta para Ajustada/Aguardando se estava pendente)
    const wasAlreadyConfirmed = Boolean(
      editingOS?.['PAGAMENTO_CONFERIDO'] === 'Sim' ||
      editingOS?.['PAGAMENTO_CONFERIDO'] === true ||
      editingOS?.['DUPLICATAS_GERADAS'] === true
    );
    const resolvedStatus = updatedRow['STATUS_OS'] || updatedRow['SITUAÇÃO'] || (wasAlreadyConfirmed ? 'No Laboratório' : 'Ajustada / Editada');
    const finalizedRow = {
      ...updatedRow,
      'STATUS_OS': resolvedStatus,
      'SITUAÇÃO': resolvedStatus,
      'STATUS': resolvedStatus,
      'PAGAMENTO_CONFERIDO': wasAlreadyConfirmed ? (updatedRow['PAGAMENTO_CONFERIDO'] ?? 'Sim') : (updatedRow['PAGAMENTO_CONFERIDO'] ?? 'Não'),
      'DUPLICATAS_GERADAS': wasAlreadyConfirmed ? (updatedRow['DUPLICATAS_GERADAS'] ?? true) : false
    };

    // 2. Salva a OS PRIMEIRO — aborta se falhar no Firestore
    let saveRes = { ok: true };
    if (onUpdateSale && editingOS) {
      const res = await onUpdateSale(editingOS, finalizedRow);
      if (res && typeof res === 'object') saveRes = res;
    } else if (onUpdateRow && editingOS) {
      const res = await onUpdateRow('Registro_Vendas', editingOS, finalizedRow);
      if (res && typeof res === 'object') saveRes = res;
    }

    if (saveRes && saveRes.ok === false) {
      alert(`Não foi possível salvar as alterações da OS: ${saveRes.error || 'erro ao gravar no banco de dados.'}`);
      return;
    }

    // 3. Sincronização de CONTAS_RECEBER (suporta tanto OS pendente quanto OS já confirmada!)
    const osNum = String(editingOS?.['OS DA VENDA'] || editingOS?.['OS'] || editingOS?.['VENDA_OS'] || editingOS?.['OS da COMPRA'] || '').trim();
    const newOSNum = String(finalizedRow['OS DA VENDA'] || finalizedRow['OS'] || finalizedRow.numeroOS || osNum || '').trim();
    const isOSRenamed = Boolean(osNum && newOSNum && osNum !== '—' && osNum.toLowerCase() !== newOSNum.toLowerCase());
    const toIsoVencDate = (dStr) => {
      if (!dStr) return '';
      const s = String(dStr).trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
        const [d, m, y] = s.split('/');
        return `${y}-${m}-${d}`;
      }
      return '';
    };

    if ((osNum || newOSNum) && osNum !== '—' && Array.isArray(receberData)) {
      let effectiveReceber = [...receberData];
      const linkedInvoices = receberData.filter(inv =>
        (osNum && isMatchingOS(inv, osNum.toLowerCase())) ||
        (newOSNum && isMatchingOS(inv, newOSNum.toLowerCase()))
      );
      const isInvOpen = (inv) => {
        const st = String(inv?.STATUS || '').trim().toLowerCase();
        return st !== 'recebido' && st !== 'pago' && st !== 'cancelado' && st !== 'reparcelado' && st !== 'liquidado' && st !== 'substituido';
      };
      const paidInvoices = linkedInvoices.filter(inv => {
        const st = String(inv?.STATUS || '').trim().toLowerCase();
        return st === 'recebido' || st === 'pago';
      });
      const pendingInvoices = linkedInvoices.filter(isInvOpen);

      let newParcelas = [];
      try {
        if (Array.isArray(finalizedRow.parcelas) && finalizedRow.parcelas.length > 0) newParcelas = finalizedRow.parcelas;
        else if (finalizedRow.PARCELAS_JSON) newParcelas = typeof finalizedRow.PARCELAS_JSON === 'string' ? JSON.parse(finalizedRow.PARCELAS_JSON) : finalizedRow.PARCELAS_JSON;
      } catch (_) { newParcelas = []; }

      const isRespTit = (
        finalizedRow.BOLETO_TITULAR_TIPO === 'responsavel' ||
        finalizedRow.boletoTitularTipo === 'responsavel' ||
        finalizedRow.TITULAR_BOLETO === 'Responsável'
      ) && Boolean(finalizedRow.BOLETO_PAGADOR_NOME || finalizedRow.RESPONSAVEL_NOME || finalizedRow['Responsável Nome']);
      const pagadorName = isRespTit
        ? (finalizedRow.BOLETO_PAGADOR_NOME || finalizedRow.RESPONSAVEL_NOME || finalizedRow['Responsável Nome'] || 'Responsável')
        : (finalizedRow.CLIENTE || currentClient?.['Nome Completo'] || 'Cliente');
      const pagadorCpf = isRespTit
        ? (finalizedRow.BOLETO_PAGADOR_CPF || finalizedRow.RESPONSAVEL_CPF || finalizedRow['Responsável CPF'] || '')
        : (finalizedRow.CPF || currentClient?.['CPF / CNPJ'] || '');
      const storeUnit = finalizedRow.CIDADE || finalizedRow.LOJA || finalizedRow.UNIDADE || currentClient?.['Cidade'] || 'Cajati';
      const restVal = parseCurrency(finalizedRow.RESTANTE);

      if (!wasAlreadyConfirmed) {
        // OS ainda não confirmada: remove duplicatas pendentes órfãs se existirem
        if (onDeleteRow && pendingInvoices.length > 0) {
          for (const inv of pendingInvoices) {
            effectiveReceber = effectiveReceber.filter(r => !(r === inv || (inv.id && r.id === inv.id)));
            await onDeleteRow('CONTAS_RECEBER', inv).catch(() => {});
          }
        }
      } else if (newParcelas.length > 0) {
        const unpaidNew = newParcelas.filter(np => {
          const numP = np.numero || 1;
          const totP = np.totalParcelas || newParcelas.length;
          return !paidInvoices.some(paid => {
            const doc = String(paid.DOCUMENTO || '').toLowerCase();
            const desc = String(paid.DESCRICAO || '').toLowerCase();
            return doc.includes(`${numP}/${totP}`) || desc.includes(`parcela ${numP}/${totP}`) || doc.includes(`parcela ${numP}`) || doc.includes(`${numP}ª`);
          });
        });
        const limit = Math.min(pendingInvoices.length, unpaidNew.length);
        for (let i = 0; i < limit; i++) {
          const inv = pendingInvoices[i];
          const np = unpaidNew[i];
          const numP = np.numero || (i + 1);
          const totP = np.totalParcelas || newParcelas.length;
          const valP = typeof np.valor === 'number' ? formatMoney(np.valor) : String(np.valor || '0,00');
          const isoVenc = toIsoVencDate(np.vencimento) || inv.DATA_VENCIMENTO || '';
          const updatedInv = {
            ...inv,
            OS: newOSNum, 'OS DA VENDA': newOSNum, VENDA_OS: newOSNum, osNumero: newOSNum,
            DOCUMENTO: `BOLETO ${numP}/${totP} - OS ${newOSNum}`,
            DESCRICAO: `OS #${newOSNum} - Parcela ${numP}/${totP} (${finalizedRow.PRODUTO || 'Óculos Completo'})`,
            VALOR: valP,
            DATA_VENCIMENTO: isoVenc, 'DATA VENCIMENTO': isoVenc, VENCIMENTO: isoVenc,
            CLIENTE: pagadorName, 'NOME CLIENTE': pagadorName, NOME: pagadorName, PAGADOR: pagadorName, PAGADOR_NOME: pagadorName,
            PAGADOR_CPF: pagadorCpf, CLIENTE_CPF: pagadorCpf, CPF: pagadorCpf,
            PAGADOR_TIPO: isRespTit ? 'Responsável' : 'Cliente',
            TITULAR_PARCELA: pagadorName, TITULAR_TIPO: isRespTit ? 'responsavel' : 'cliente',
            CIDADE: storeUnit, LOJA: storeUnit, UNIDADE: storeUnit, MEIO_PAGAMENTO: 'Boleto'
          };
          effectiveReceber = effectiveReceber.map(r => (r === inv || (inv.id && r.id === inv.id)) ? updatedInv : r);
          if (onUpdateRow) await onUpdateRow('CONTAS_RECEBER', inv, updatedInv).catch(() => {});
        }
        if (unpaidNew.length > pendingInvoices.length && onAddRow) {
          for (let i = pendingInvoices.length; i < unpaidNew.length; i++) {
            const np = unpaidNew[i];
            const numP = np.numero || (i + 1);
            const totP = np.totalParcelas || newParcelas.length;
            const valP = typeof np.valor === 'number' ? formatMoney(np.valor) : String(np.valor || '0,00');
            const isoVenc = toIsoVencDate(np.vencimento) || new Date().toISOString().split('T')[0];
            const newInv = {
              CLIENTE_ID: finalizedRow.CLIENTE_ID || currentClient?.id || '',
              CLIENTE_CPF: pagadorCpf, CPF: pagadorCpf, CLIENTE: pagadorName, 'NOME CLIENTE': pagadorName, NOME: pagadorName,
              PAGADOR: pagadorName, PAGADOR_NOME: pagadorName, PAGADOR_CPF: pagadorCpf,
              PAGADOR_TIPO: isRespTit ? 'Responsável' : 'Cliente', TITULAR_PARCELA: pagadorName, TITULAR_TIPO: isRespTit ? 'responsavel' : 'cliente',
              PACIENTE: finalizedRow.CLIENTE || currentClient?.['Nome Completo'] || '',
              DESCRICAO: `OS #${newOSNum} - Parcela ${numP}/${totP} (${finalizedRow.PRODUTO || 'Óculos Completo'})`,
              VENDA_OS: newOSNum, OS: newOSNum, 'OS DA VENDA': newOSNum, DOCUMENTO: `BOLETO ${numP}/${totP} - OS ${newOSNum}`,
              VALOR: valP, DATA_VENCIMENTO: isoVenc, 'DATA VENCIMENTO': isoVenc, VENCIMENTO: isoVenc,
              STATUS: 'Pendente', CIDADE: storeUnit, LOJA: storeUnit, UNIDADE: storeUnit, MEIO_PAGAMENTO: 'Boleto',
              DATA_CADASTRO: new Date().toLocaleDateString('pt-BR')
            };
            effectiveReceber.push(newInv);
            await onAddRow('CONTAS_RECEBER', newInv).catch(() => {});
          }
        }
        if (pendingInvoices.length > unpaidNew.length && onDeleteRow) {
          for (let i = unpaidNew.length; i < pendingInvoices.length; i++) {
            const delInv = pendingInvoices[i];
            effectiveReceber = effectiveReceber.filter(r => !(r === delInv || (delInv.id && r.id === delInv.id)));
            await onDeleteRow('CONTAS_RECEBER', delInv).catch(() => {});
          }
        }
        if (paidInvoices.length > 0 && isOSRenamed && onUpdateRow) {
          for (const inv of paidInvoices) {
            const updatedPaid = {
              ...inv, OS: newOSNum, 'OS DA VENDA': newOSNum, VENDA_OS: newOSNum, osNumero: newOSNum,
              DESCRICAO: String(inv.DESCRICAO || '').replace(new RegExp(osNum, 'gi'), newOSNum),
              DOCUMENTO: String(inv.DOCUMENTO || '').replace(new RegExp(osNum, 'gi'), newOSNum)
            };
            effectiveReceber = effectiveReceber.map(r => (r === inv || (inv.id && r.id === inv.id)) ? updatedPaid : r);
            await onUpdateRow('CONTAS_RECEBER', inv, updatedPaid).catch(() => {});
          }
        }
      } else if (restVal <= 0 && pendingInvoices.length > 0 && onDeleteRow) {
        for (const pend of pendingInvoices) {
          effectiveReceber = effectiveReceber.filter(r => !(r === pend || (pend.id && r.id === pend.id)));
          await onDeleteRow('CONTAS_RECEBER', pend).catch(() => {});
        }
      } else if (linkedInvoices.length > 0 && onUpdateRow) {
        for (const inv of linkedInvoices) {
          const isSinglePending = pendingInvoices.length === 1 && inv === pendingInvoices[0] && restVal > 0;
          const updatedInv = {
            ...inv,
            ...(isOSRenamed ? {
              OS: newOSNum, 'OS DA VENDA': newOSNum, VENDA_OS: newOSNum, osNumero: newOSNum,
              DESCRICAO: String(inv.DESCRICAO || '').replace(new RegExp(osNum, 'gi'), newOSNum),
              DOCUMENTO: String(inv.DOCUMENTO || '').replace(new RegExp(osNum, 'gi'), newOSNum)
            } : {}),
            ...(isSinglePending ? {
              VALOR: formatMoney(restVal),
              ...(finalizedRow.FORMA_RESTANTE ? { MEIO_PAGAMENTO: finalizedRow.FORMA_RESTANTE } : {})
            } : {}),
            CLIENTE: pagadorName, 'NOME CLIENTE': pagadorName, NOME: pagadorName, PAGADOR: pagadorName, PAGADOR_NOME: pagadorName,
            PAGADOR_CPF: pagadorCpf, CLIENTE_CPF: pagadorCpf, CPF: pagadorCpf,
            CIDADE: storeUnit, LOJA: storeUnit, UNIDADE: storeUnit
          };
          effectiveReceber = effectiveReceber.map(r => (r === inv || (inv.id && r.id === inv.id)) ? updatedInv : r);
          await onUpdateRow('CONTAS_RECEBER', inv, updatedInv).catch(() => {});
        }
      }

      // Recalcula o Valor Devido real do cliente com base em effectiveReceber pós-mutações
      if (currentClient && onUpdateRow) {
        const clientOpenInvoices = effectiveReceber.filter(r => {
          const matchCli = (currentClient.id && r.CLIENTE_ID === currentClient.id) ||
            (currentClient['CPF / CNPJ'] && (r.CPF === currentClient['CPF / CNPJ'] || r.CLIENTE_CPF === currentClient['CPF / CNPJ'])) ||
            (currentClient['Nome Completo'] && (r.CLIENTE === currentClient['Nome Completo'] || r.NOME === currentClient['Nome Completo']));
          return matchCli && isInvOpen(r);
        });
        const newDebt = clientOpenInvoices.reduce((sum, inv) => sum + parseCurrency(inv.VALOR), 0);
        const updatedClient = {
          ...currentClient,
          'Valor Devido': formatMoney(newDebt),
          'Status de Pagamento': newDebt === 0 ? 'Em dia' : currentClient['Status de Pagamento']
        };
        try {
          await onUpdateRow('CLIENTES_CADASTRADOS', currentClient, updatedClient);
          setCurrentClient(updatedClient);
          if (onUpdateClient) onUpdateClient({ oldRow: currentClient, newRow: updatedClient });
        } catch (debtErr) {
          console.warn('Erro ao atualizar débito do cliente na edição da OS:', debtErr);
        }
      }
    }

    if (onUpdateRow && editingOS) {
      const fullData = data && Object.keys(data).length > 0 ? data : {
        Registro_Vendas: clientHistory,
        CONTAS_RECEBER: receberData
      };
      // 🛡️ skipSalesUpdate: true impede que syncOSPaymentDate sobrescreva a OS recém-salva com o closure antigo de clientHistory!
      await syncOSPaymentDate({
        osNumber: newOSNum || osNum,
        saleRow: finalizedRow,
        newDate: finalizedRow['DATA DA VENDA'] || finalizedRow['DATA'],
        newTime: finalizedRow.hora || finalizedRow.HORA,
        data: fullData,
        onUpdateRow,
        skipSalesUpdate: true
      });
      if (isOSRenamed && osNum) {
        await syncOSPaymentDate({
          osNumber: osNum,
          saleRow: finalizedRow,
          newDate: finalizedRow['DATA DA VENDA'] || finalizedRow['DATA'],
          newTime: finalizedRow.hora || finalizedRow.HORA,
          data: fullData,
          onUpdateRow,
          skipSalesUpdate: true
        });
      }

      // 🛡️ Sincronização completa no FLUXO_CAIXA (valor, formaPagamento, paymentSplits, loja, nº OS, motivo, detalhes e cortesia)
      const fluxoList = Array.isArray(fullData['FLUXO_CAIXA']) ? fullData['FLUXO_CAIXA'] : [];
      const matchingCash = fluxoList.filter(m =>
        isCashMovementMatchingOS(m, {
          saleId: editingOS?.id || finalizedRow?.id || '',
          oldOSNum: osNum,
          newOSNum
        })
      );
      if (matchingCash.length > 0) {
        const primaryCashMov = matchingCash[0];
        try {
          const syncedMov = buildSyncedCashMovementFromSale(
            {
              ...finalizedRow,
              id: finalizedRow.id || editingOS?.id || ''
            },
            primaryCashMov
          );
          await onUpdateRow('FLUXO_CAIXA', primaryCashMov, syncedMov);
        } catch (fcSyncErr) {
          console.warn('Aviso ao sincronizar FLUXO_CAIXA na edição de OS pelo perfil:', fcSyncErr);
        }
        if (matchingCash.length > 1 && onDeleteRow) {
          for (const extraMov of matchingCash.slice(1)) {
            await onDeleteRow('FLUXO_CAIXA', extraMov).catch(() => {});
          }
        }
      } else if (onAddRow && !finalizedRow.isSecondaryOS) {
        const candidateMov = buildSyncedCashMovementFromSale({
          ...finalizedRow,
          id: finalizedRow.id || editingOS?.id || ''
        }, null);
        if (candidateMov && candidateMov.valor > 0) {
          await onAddRow('FLUXO_CAIXA', candidateMov).catch(() => {});
        }
      }
    }
    setLocalHistory(prev => prev.map(item => {
      const isThis = item === editingOS ||
        (item.id && item.id === editingOS?.id) ||
        (item['OS DA VENDA'] && item['OS DA VENDA'] === editingOS?.['OS DA VENDA']) ||
        (item['OS'] && item['OS'] === editingOS?.['OS']);
      return isThis ? finalizedRow : item;
    }));
    setEditingOS(null);
    setOsSuccessMessage(true);
    setTimeout(() => setOsSuccessMessage(false), 5000);
  };

  // Formulário de Edição Interna no Modal
  const [editFormData, setEditFormData] = useState({});
  // 🛡️ Guarda de sessão: evita que sincronização em segundo plano do Firestore apague o formulário de edição ou saia do modo edição enquanto o usuário digita
  const initializedProfileKeyRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !clientData) {
      initializedProfileKeyRef.current = null;
      return;
    }
    const profileKey = String(
      clientData.id || clientData._id || clientData['CPF / CNPJ'] || clientData['CPF'] || clientData['Nome Completo'] || clientData['NOME'] || 'open'
    );
    if (initializedProfileKeyRef.current === profileKey) {
      return;
    }
    initializedProfileKeyRef.current = profileKey;
    if (clientData) {
      setCurrentClient(clientData);
      setEditFormData(extractClientEditFormValues(clientData));
      setIsEditing(false);
      setIsRegisteringPayment(false);
      setIsAddingPurchase(false);
    }
  }, [clientData, isOpen]);

  // Ressincroniza editFormData a partir do currentClient mais recente ao entrar em modo edição
  // (impede que documentos/anexos recém-enviados na visualização sejam apagados ao editar cadastro)
  const handleEnterEditMode = () => {
    setEditFormData(extractClientEditFormValues(currentClient || clientData || {}));
    setIsEditing(true);
  };

  const handleInlineDocumentChange = async (fieldKey, val) => {
    const baseClient = currentClient || clientData || {};
    const updated = buildSanitizedClientUpdate(baseClient, { [fieldKey]: val || '' });

    const payloadBytes = estimateFirestoreDocBytes(updated);
    if (payloadBytes > FIRESTORE_SAFE_DOC_BYTES) {
      const kb = Math.round(payloadBytes / 1024);
      alert(`Não foi possível anexar: o cadastro com os documentos ficou com ${kb} KB (limite seguro: 950 KB). Escolha uma foto ou arquivo menor.`);
      return;
    }

    let saveResult = { ok: true, synced: true, queued: false };
    try {
      if (onUpdateClient) {
        const res = await onUpdateClient({ oldRow: baseClient, newRow: updated });
        if (res && typeof res === 'object') saveResult = res;
      } else if (onUpdateRow) {
        const res = await onUpdateRow('CLIENTES_CADASTRADOS', baseClient, updated);
        if (res && typeof res === 'object') saveResult = res;
      }
    } catch (err) {
      alert(err?.message || 'Erro ao salvar documento do cliente.');
      return;
    }

    if (saveResult.ok === false) {
      alert(saveResult.error || 'Erro ao salvar documento do cliente.');
      return;
    }

    setCurrentClient(updated);
    setEditFormData(prev => ({ ...prev, [fieldKey]: val || '' }));
  };

  const [newPurchase, setNewPurchase] = useState({
    'DATA  DA VENDA': new Date().toISOString().split('T')[0],
    'PRODUTO': '',
    'VALOR TOTAL': '',
    'SITUAÇÃO': 'Pago',
    'OS DA VENDA': ''
  });

  // Lista de OSs do cliente obtidas do histórico de compras e cadastro
  const clientSalesOSList = useMemo(() => {
    const list = new Set();
    const directOS = currentClient?.['numeroOS'] || currentClient?.['OS DA VENDA'] || currentClient?.['OS'] || currentClient?.['VENDA_OS'];
    if (directOS && String(directOS).trim() && String(directOS).trim() !== '—' && String(directOS).trim() !== '-' && String(directOS).trim() !== 'N/A') {
      list.add(String(directOS).replace(/^#/, '').trim());
    }
    if (clientHistory && Array.isArray(clientHistory)) {
      clientHistory.forEach(c => {
        const os = c['OS DA VENDA'] || c['OS'] || c['VENDA_OS'] || c['OS_VENDA'] || c['numeroOS'] || c['osNumber'] || c['Nº DA OS'];
        if (os && String(os).trim() && String(os).trim() !== '—' && String(os).trim() !== '-' && String(os).trim() !== 'N/A') {
          list.add(String(os).replace(/^#/, '').trim());
        }
      });
    }
    return Array.from(list);
  }, [clientHistory, currentClient]);

  // 🛡️ Cruzamento Completo e Unificado das Duplicatas/Mensalidades do Cliente e do Responsável Legal
  const clientErpInvoices = useMemo(() => {
    if (!currentClient) return [];

    const clean = (val) => String(val || '').toLowerCase().trim();
    const cleanDigits = (val) => String(val || '').replace(/\D/g, '');

    const clientNameNorm = clean(currentClient['Nome Completo'] || currentClient['NOME'] || currentClient['CLIENTE'] || currentClient['Nome']);
    const clientCpfDigits = cleanDigits(currentClient['CPF / CNPJ'] || currentClient['CPF'] || currentClient['CNPJ']);

    const respNameNorm = clean(
      currentClient['Responsável Nome'] || 
      currentClient['Responsável Legal'] || 
      currentClient['RESPONSAVEL_NOME'] || 
      currentClient['RESPONSAVEL_LEGAL'] || 
      currentClient['Responsável'] || 
      currentClient['RESPONSAVEL'] || 
      currentClient['responsavelNome'] || 
      currentClient['Nome Responsável']
    );
    const respCpfDigits = cleanDigits(
      currentClient['Responsável CPF'] || 
      currentClient['RESPONSAVEL_CPF'] || 
      currentClient['responsavelCpf'] || 
      currentClient['CPF Responsável']
    );

    const rawMatches = (receberData || []).filter(item => {
      if (!item) return false;

      // 1. Vínculo canônico direto com o cadastro do cliente
      if (isSameClient(currentClient, item)) return true;

      const itemCpfDigits = cleanDigits(item.CPF || item.CLIENTE_CPF || item['CPF / CNPJ'] || item.cpf || item.cpf_cnpj);
      const itemClientNameNorm = clean(item.CLIENTE || item.NOME || item['Nome Completo'] || item.cliente || item.nome);
      const itemPacienteNorm = clean(item.PACIENTE || item.NOME_BENEFICIARIO || item.CLIENTE_BENEFICIARIO || item.beneficiario || item.paciente);
      const itemPagadorNameNorm = clean(item.PAGADOR_NOME || item.BOLETO_PAGADOR_NOME || item.TITULAR_PARCELA || item['Nome Pagador'] || item.pagadorNome);
      const itemPagadorCpfDigits = cleanDigits(item.PAGADOR_CPF || item.BOLETO_PAGADOR_CPF || item['CPF Pagador'] || item.pagadorCpf);
      const itemRespNameNorm = clean(item.RESPONSAVEL_NOME || item.RESPONSAVEL_LEGAL || item['Responsável Nome'] || item.responsavelNome || item.RESPONSAVEL);
      const itemRespCpfDigits = cleanDigits(item.RESPONSAVEL_CPF || item['Responsável CPF'] || item.responsavelCpf);

      // Match pelo CPF do cliente (como titular, pagador, paciente ou responsável)
      if (clientCpfDigits && clientCpfDigits.length >= 7) {
        if (itemCpfDigits === clientCpfDigits || itemPagadorCpfDigits === clientCpfDigits || itemRespCpfDigits === clientCpfDigits) return true;
      }

      // Match pelo Nome do cliente
      if (clientNameNorm && clientNameNorm.length >= 3) {
        if (
          itemClientNameNorm === clientNameNorm || 
          itemPacienteNorm === clientNameNorm || 
          itemPagadorNameNorm === clientNameNorm || 
          itemRespNameNorm === clientNameNorm ||
          (clientNameNorm.length > 5 && itemClientNameNorm.includes(clientNameNorm)) ||
          (clientNameNorm.length > 5 && itemPacienteNorm.includes(clientNameNorm)) ||
          (clientNameNorm.length > 5 && itemPagadorNameNorm.includes(clientNameNorm)) ||
          (clientNameNorm.length > 5 && itemRespNameNorm.includes(clientNameNorm))
        ) return true;
      }

      // 2. Vínculo cruzado com o Responsável Legal cadastrado no cliente (mensalidades onde o responsável é o pagador/titular)
      if (respCpfDigits && respCpfDigits.length >= 7) {
        if (itemCpfDigits === respCpfDigits || itemPagadorCpfDigits === respCpfDigits || itemRespCpfDigits === respCpfDigits) return true;
      }
      if (respNameNorm && respNameNorm.length >= 3) {
        if (
          itemClientNameNorm === respNameNorm || 
          itemPagadorNameNorm === respNameNorm || 
          itemRespNameNorm === respNameNorm ||
          (respNameNorm.length > 5 && itemClientNameNorm.includes(respNameNorm)) ||
          (respNameNorm.length > 5 && itemPagadorNameNorm.includes(respNameNorm)) ||
          (respNameNorm.length > 5 && itemRespNameNorm.includes(respNameNorm))
        ) return true;
      }

      // 3. Match pelo número de OS vinculado às compras do cliente
      const itemOS = String(item.VENDA_OS || item.OS || item.venda_os || item['Nº DA OS'] || item['OS DA VENDA'] || '').replace(/^#/, '').trim();
      if (itemOS && clientSalesOSList.includes(itemOS)) return true;

      return false;
    });

    const fluxoCaixa = data?.['FLUXO_CAIXA'] || [];
    const salesPool = data?.['Registro_Vendas'] || clientHistory || [];

    // 🛡️ Fidelidade ao Banco de Dados: preserva com exatidão o status do banco
    const combined = [...rawMatches];
    (localRegisteredPayments || []).forEach(loc => {
      if (!combined.some(c => c.id === loc.id)) {
        combined.push(loc);
      }
    });

    // Reconciliação com parcelas estruturadas (PARCELAS_JSON) do histórico de compras
    (clientHistory || []).forEach(compra => {
      let parcs = [];
      try {
        if (Array.isArray(compra.parcelas)) parcs = compra.parcelas;
        else if (compra['PARCELAS_JSON']) parcs = typeof compra['PARCELAS_JSON'] === 'string' ? JSON.parse(compra['PARCELAS_JSON']) : compra['PARCELAS_JSON'];
        else if (compra.raw?.PARCELAS_JSON) parcs = typeof compra.raw.PARCELAS_JSON === 'string' ? JSON.parse(compra.raw.PARCELAS_JSON) : compra.raw.PARCELAS_JSON;
      } catch (_) { parcs = []; }

      if (!Array.isArray(parcs) || parcs.length === 0) return;
      const cOS = String(compra['OS DA VENDA'] || compra.OS || compra.VENDA_OS || compra.numeroOS || '').replace(/^#/, '').trim();

      parcs.forEach((p, idx) => {
        const numP = p.numero || (idx + 1);
        const totP = p.totalParcelas || parcs.length;
        const dueIso = String(p.vencimento || p.dataVencimento || '');
        const alreadyIn = combined.some(r => {
          const rOS = String(r.VENDA_OS || r.OS || '').replace(/^#/, '').trim();
          const rDoc = String(r.DOCUMENTO || '').toLowerCase();
          return (cOS && rOS === cOS) && (rDoc.includes(`${numP}/${totP}`) || r.DATA_VENCIMENTO === dueIso);
        });

        if (!alreadyIn) {
          const isParcPaid = Boolean(
            p.status === 'Recebido' || 
            p.status === 'Pago' || 
            p.status === 'Liquidado' ||
            p.pago === true || 
            p.pago === 'sim' || 
            p.dataPagamento || 
            p.dataRecebimento
          );

          const initialStatus = isParcPaid ? 'Recebido' : (p.status || 'Pendente');

          const candidate = {
            id: `boleto_profile_${compra.id || cOS}_${numP}_${dueIso || idx}`,
            CLIENTE_ID: currentClient.id || '',
            CLIENTE_CPF: currentClient['CPF / CNPJ'] || currentClient['CPF'] || '',
            CPF: currentClient['CPF / CNPJ'] || currentClient['CPF'] || '',
            CLIENTE: currentClient['Nome Completo'] || currentClient['NOME'] || 'Cliente',
            PAGADOR_NOME: compra.BOLETO_PAGADOR_NOME || currentClient['Nome Completo'] || 'Cliente',
            DOCUMENTO: `BOLETO ${numP}/${totP} - OS ${cOS || 'PDV'}`,
            DESCRICAO: `OS #${cOS || 'PDV'} - Parcela ${numP}/${totP}`,
            VALOR: typeof p.valor === 'number' ? p.valor.toFixed(2).replace('.', ',') : String(p.valor || '0,00'),
            DATA_VENCIMENTO: dueIso,
            'DATA VENCIMENTO': dueIso,
            VENCIMENTO: dueIso,
            STATUS: initialStatus,
            status: initialStatus,
            MEIO_PAGAMENTO: 'Boleto',
            VENDA_OS: cOS,
            OS: cOS,
            ...(isParcPaid ? {
              DATA_RECEBIMENTO: p.dataPagamento || p.dataRecebimento || new Date().toLocaleDateString('pt-BR'),
              DATA_PAGAMENTO: p.dataPagamento || p.dataRecebimento || new Date().toLocaleDateString('pt-BR')
            } : {})
          };

          // Se a parcela gerada continua 'Pendente', checa se já existe outra paga para a mesma OS e parcela
          const hasPaidDuplicate = combined.some(r => {
            const rSt = String(r.STATUS || r.status || '').toLowerCase().trim();
            if (!['recebido', 'pago', 'liquidado'].includes(rSt)) return false;
            const rOS = String(r.VENDA_OS || r.OS || '').replace(/^#/, '').trim().toLowerCase();
            const rDoc = String(r.DOCUMENTO || '').toLowerCase();
            const matchesOS = Boolean(cOS && rOS && rOS === cOS.toLowerCase());
            const matchesNum = rDoc.includes(`${numP}/${totP}`) || rDoc.includes(`parcela ${numP}/${totP}`) || rDoc.includes(`parcela ${numP} `);
            return matchesOS && matchesNum;
          });

          if (!hasPaidDuplicate) {
            combined.push(candidate);
          }
        }
      });
    });

    return combined;
  }, [receberData, currentClient, clientSalesOSList, localRegisteredPayments, clientHistory, data]);

  // Recibos e movimentações em dinheiro/PIX/cartão do cliente e responsável registrados no Fluxo de Caixa
  const clientCashReceipts = useMemo(() => {
    const fluxo = data?.['FLUXO_CAIXA'] || [];
    if (!Array.isArray(fluxo) || fluxo.length === 0 || !currentClient) return [];

    const clean = (val) => String(val || '').toLowerCase().trim();
    const cleanDigits = (val) => String(val || '').replace(/\D/g, '');

    const clientNameNorm = clean(currentClient['Nome Completo'] || currentClient['NOME'] || currentClient['CLIENTE'] || currentClient['Nome']);
    const clientCpfDigits = cleanDigits(currentClient['CPF / CNPJ'] || currentClient['CPF'] || currentClient['CNPJ']);
    const respNameNorm = clean(currentClient['Responsável Nome'] || currentClient['Responsável Legal'] || currentClient['RESPONSAVEL_NOME'] || currentClient['responsavelNome']);
    const respCpfDigits = cleanDigits(currentClient['Responsável CPF'] || currentClient['RESPONSAVEL_CPF'] || currentClient['responsavelCpf']);

    const matched = fluxo.filter(mov => {
      if (!mov) return false;
      if (isSameClient(currentClient, mov)) return true;

      const movCpfDigits = cleanDigits(mov.CPF || mov.CLIENTE_CPF || mov.cpf || mov.responsavelCpf || mov.RESPONSAVEL_CPF);
      const movClientNorm = clean(mov.cliente || mov.CLIENTE || mov.nome || mov.responsavelNome || mov.RESPONSAVEL_NOME);

      if (clientCpfDigits && clientCpfDigits.length >= 7 && movCpfDigits === clientCpfDigits) return true;
      if (clientNameNorm && clientNameNorm.length >= 3 && (movClientNorm === clientNameNorm || (clientNameNorm.length > 5 && movClientNorm.includes(clientNameNorm)))) return true;

      if (respCpfDigits && respCpfDigits.length >= 7 && movCpfDigits === respCpfDigits) return true;
      if (respNameNorm && respNameNorm.length >= 3 && (movClientNorm === respNameNorm || (respNameNorm.length > 5 && movClientNorm.includes(respNameNorm)))) return true;

      const osMov = String(mov.osNumero || mov.OS || mov.VENDA_OS || mov['OS DA VENDA'] || '').replace(/^#/, '').trim();
      if (osMov && clientSalesOSList.includes(osMov)) return true;
      return false;
    });

    // 🛡️ Deduplicação inteligente de movimentações idênticas no Fluxo de Caixa (mesmo cliente, valor, data e método)
    const seen = new Set();
    const uniqueReceipts = [];

    matched.forEach(mov => {
      const val = parseCurrency(mov.valor || mov.VALOR || 0).toFixed(2);
      const dt = String(mov.data || mov.DATA || '').trim();
      const method = String(mov.formaPagamento || mov.FORMA_PAGAMENTO || '').toUpperCase().trim();
      const os = String(mov.osNumero || mov.OS || '').toUpperCase().replace(/^#/, '').trim();
      // Chave única: data + valor + método + os
      const key = `${dt}_${val}_${method}_${os}`;
      if (seen.has(key)) return;
      seen.add(key);
      uniqueReceipts.push(mov);
    });

    return uniqueReceipts;
  }, [data, currentClient, clientSalesOSList]);

  // Cálculos financeiros em tempo real sincronizados com CONTAS_RECEBER (ERP)
  const realFinancials = useMemo(() => {
    let saldoDevedorReal = 0;
    let totalRecebidoReal = 0;
    let hasOverdue = false;
    let hasPending = false;
    const nowL = new Date();
    const todayStr = `${nowL.getFullYear()}-${String(nowL.getMonth() + 1).padStart(2, '0')}-${String(nowL.getDate()).padStart(2, '0')}`;

    clientErpInvoices.forEach(inv => {
      const val = parseCurrency(inv.VALOR || inv.valor || 0);
      const stNorm = String(inv.STATUS || inv.status || 'Pendente').trim().toLowerCase();
      const isPaid = stNorm === 'recebido' || stNorm === 'pago';
      const isInactive = stNorm === 'cancelado' || stNorm === 'reparcelado' || stNorm === 'liquidado' || stNorm === 'substituido';
      const rawDtVenc = String(inv.DATA_VENCIMENTO || inv['DATA VENCIMENTO'] || inv.VENCIMENTO || '').trim();
      const isoDtVenc = /^\d{2}\/\d{2}\/\d{4}$/.test(rawDtVenc) ? rawDtVenc.split('/').reverse().join('-') : rawDtVenc.slice(0, 10);

      if (isPaid) {
        totalRecebidoReal += val;
      } else if (!isInactive) {
        saldoDevedorReal += val;
        hasPending = true;
        if (isoDtVenc && isoDtVenc < todayStr) {
          hasOverdue = true;
        }
      }
    });

    if (clientErpInvoices.length === 0) {
      saldoDevedorReal = parseCurrency(currentClient?.['Valor Devido'] || currentClient?.['VALOR DEVIDO'] || 0);
    }

    let statusReal = 'Em dia';
    if (saldoDevedorReal > 0) {
      statusReal = hasOverdue ? 'Inadimplente' : (clientErpInvoices.length === 0 && currentClient?.['Status de Pagamento'] === 'Inadimplente' ? 'Inadimplente' : 'Pendente');
    } else if (clientErpInvoices.length === 0 && currentClient?.['Status de Pagamento'] === 'Inadimplente') {
      statusReal = 'Inadimplente';
    }

    return {
      saldoDevedorReal,
      totalRecebidoReal,
      statusReal,
      hasPending,
      hasOverdue
    };
  }, [clientErpInvoices, currentClient]);

  const buildInstallmentReceiptPayload = (inv, customVal = null, customDate = null) => {
    if (!inv) return null;
    const val = customVal !== null ? customVal : parseCurrency(inv.VALOR || inv.valor);
    const dateStr = customDate
      ? (customDate.includes('-') ? customDate.split('-').reverse().join('/') : customDate)
      : (inv.DATA_PAGAMENTO || inv.DATA_RECEBIMENTO || new Date().toLocaleDateString('pt-BR'));

    const osNum = String(inv.VENDA_OS || inv.OS || inv.venda_os || '').replace(/^#/, '');
    const docDesc = String(inv.DOCUMENTO || inv.DESCRICAO || inv.descricao || 'Parcela');

    let numParc = null;
    let totParc = null;
    const matchParc = docDesc.match(/(\d+)\s*(?:\/|de)\s*(\d+)/i) || (inv.NUMERO_PARCELA ? [null, inv.NUMERO_PARCELA, inv.TOTAL_PARCELAS] : null);
    if (matchParc) {
      numParc = matchParc[1];
      totParc = matchParc[2];
    }

    const currentDebt = parseCurrency(currentClient?.['Valor Devido'] || 0);
    const newDebt = Math.max(0, currentDebt - val);
    const pendingInvoices = (clientErpInvoices || []).filter(i => {
      const isThis = i === inv || (i.id && i.id === inv.id);
      if (isThis) return false;
      const st = String(i.STATUS || i.status || '').toLowerCase();
      return st !== 'recebido' && st !== 'pago';
    });

    const isEntrada = /entrada|sinal/i.test(docDesc);
    const tipo = isEntrada
      ? 'Entrada do Acordo'
      : (numParc && totParc ? `Parcela ${numParc} de ${totParc}` : 'Parcela do Acordo');

    return {
      reciboNumero: `REC-${osNum || 'FIN'}-${Date.now().toString().slice(-5)}`,
      dataPagamento: dateStr,
      horaPagamento: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      unidade: currentClient?.['Cidade'] || inv.UNIDADE || inv.CIDADE || 'Cajati',
      operador: currentUser?.username || 'Yasmin Ótica',
      clienteNome: currentClient?.['Nome Completo'] || currentClient?.['NOME'] || inv.CLIENTE || 'Cliente',
      responsavelNome: currentClient?.['Responsável'] || currentClient?.['RESPONSÁVEL'] || currentClient?.['Nome Responsável'] || currentClient?.['Responsável Legal'] || inv.RESPONSAVEL || inv.responsavel || '',
      clienteCpf: currentClient?.['CPF / CNPJ'] || currentClient?.['CPF'] || inv.CLIENTE_CPF || '',
      clienteTelefone: currentClient?.['WhatsApp'] || currentClient?.['TELEFONE'] || '',
      clienteEndereco: [currentClient?.['Rua'], currentClient?.['Número'], currentClient?.['Bairro'], currentClient?.['Cidade']].filter(Boolean).join(', '),
      osNumero: osNum,
      acordoId: inv.REPARCELAMENTO_ID || inv.ACORDO_ID || '',
      tipoPagamento: tipo,
      numeroParcela: numParc,
      totalParcelas: totParc,
      vencimentoOriginal: inv.DATA_VENCIMENTO || inv['DATA VENCIMENTO'] || inv.VENCIMENTO || dateStr,
      valorPago: val,
      meioPagamento: inv.MEIO_PAGAMENTO || inv.FORMA_PAGAMENTO || 'Boleto',
      totalAcordo: null,
      saldoRestante: newDebt,
      parcelasRestantes: pendingInvoices.length,
      observacoes: inv.OBSERVACOES || `Pagamento efetuado com sucesso via ${inv.MEIO_PAGAMENTO || 'Boleto'}.`
    };
  };

  const handlePrintSingleReceipt = (inv) => {
    const payload = buildInstallmentReceiptPayload(inv);
    setPrintReparcelamentoReceiptData(payload);
    setTimeout(() => {
      window.print();
    }, 250);
  };

  // 🧾 Imprime o Recibo Oficial A4 de uma Venda / Compra do Histórico
  const handlePrintPurchaseReceipt = (compra) => {
    const resolvedFin = resolveOSFinancials(compra, currentClient);
    const valEntrada = resolvedFin.entradaNum;
    const valRestante = resolvedFin.restanteNum;
    const osNum = String(compra['OS DA VENDA'] || compra['OS'] || compra['VENDA_OS'] || '').replace(/^#/, '');
    const forma = compra['FORMAS_PAGAMENTO'] || compra['FORMA_PAGTO'] || compra['MEIO_PAGAMENTO'] || compra['FORMA DE PAGAMENTO'] || 'Dinheiro';
    const dataCompra = compra['DATA  DA VENDA'] || compra['DATA DA VENDA'] || compra['DATA'] || compra['data_venda'] || new Date().toLocaleDateString('pt-BR');
    
    const payload = buildGeneralPaymentReceiptPayload({
      amount: valEntrada,
      osNumero: osNum,
      paymentDate: dataCompra,
      paymentMethod: forma,
      clientData: currentClient,
      currentUser,
      saldoRestante: valRestante
    });
    setPrintReparcelamentoReceiptData(payload);
    setTimeout(() => {
      window.print();
    }, 250);
  };

  // 🧾 Imprime o Recibo Oficial A4 de um lançamento do Fluxo de Caixa
  const handlePrintCashReceipt = (mov) => {
    const val = parseCurrency(mov.valor || mov.VALOR || 0);
    const osNum = String(mov.osNumero || mov.OS || mov.VENDA_OS || '').replace(/^#/, '');
    const forma = mov.formaPagamento || mov.FORMA_PAGAMENTO || mov.meioPagamento || 'Dinheiro';
    const dataMov = mov.data || mov.DATA || (mov.dataHora ? new Date(mov.dataHora).toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR'));
    
    const payload = buildGeneralPaymentReceiptPayload({
      amount: val,
      osNumero: osNum,
      paymentDate: dataMov,
      paymentMethod: forma,
      clientData: currentClient,
      currentUser,
      saldoRestante: parseCurrency(currentClient?.['Valor Devido'] || 0)
    });
    setPrintReparcelamentoReceiptData(payload);
    setTimeout(() => {
      window.print();
    }, 250);
  };

  // 🧾 Imprime o Recibo Oficial A4 com os dados preenchidos no formulário de pagamento
  const handlePrintFormReceipt = () => {
    const num = parseCurrency(paymentAmount);
    if (!num || num <= 0) {
      alert('Informe um valor de pagamento válido maior que zero para emitir o recibo.');
      return;
    }
    const payload = buildGeneralPaymentReceiptPayload({
      amount: num,
      osNumero: paymentOS,
      paymentDate,
      paymentMethod,
      clientData: currentClient,
      currentUser
    });
    setPrintReparcelamentoReceiptData(payload);
    setTimeout(() => {
      window.print();
    }, 250);
  };

  // 💰 Submissão do Formulário de Registro de Pagamento do Cliente
  const handlePaymentFormSubmit = async (e) => {
    e.preventDefault();
    const num = parseCurrency(paymentAmount);
    if (!num || num <= 0) {
      alert('Informe um valor de pagamento válido maior que zero.');
      return;
    }

    if (onRegisterPayment) {
      onRegisterPayment(paymentAmount, paymentOS, null, {
        paymentDate,
        paymentMethod,
        countInCash: true
      });

      // Atualização instantânea da interface
      const currentDebt = parseCurrency(currentClient?.['Valor Devido'] || 0);
      const newDebt = Math.max(0, currentDebt - num);
      const newStatus = newDebt === 0 ? 'Em dia' : currentClient?.['Status de Pagamento'];
      const updatedClient = {
        ...currentClient,
        'Valor Devido': newDebt.toFixed(2).replace('.', ','),
        'Status de Pagamento': newStatus
      };
      setCurrentClient(updatedClient);

      // Se selecionado, dispara impressão automática do Recibo Oficial A4
      if (shouldPrintReceipt) {
        const payload = buildGeneralPaymentReceiptPayload({
          amount: num,
          osNumero: paymentOS,
          paymentDate,
          paymentMethod,
          clientData: currentClient,
          currentUser,
          saldoRestante: newDebt
        });
        setPrintReparcelamentoReceiptData(payload);
        setTimeout(() => {
          window.print();
        }, 300);
      }

      setIsRegisteringPayment(false);
      setPaymentAmount('');
      setPaymentOS('');
      return;
    }

    // Atualização instantânea da interface
    const currentDebt = parseCurrency(currentClient?.['Valor Devido'] || 0);
    const newDebt = Math.max(0, currentDebt - num);
    const newStatus = newDebt === 0 ? 'Em dia' : currentClient?.['Status de Pagamento'];
    const updatedClient = {
      ...currentClient,
      'Valor Devido': newDebt.toFixed(2).replace('.', ','),
      'Status de Pagamento': newStatus
    };
    setCurrentClient(updatedClient);

    if (onUpdateClient) {
      onUpdateClient({ oldRow: currentClient, newRow: updatedClient });
    } else if (onUpdateRow) {
      onUpdateRow('CLIENTES_CADASTRADOS', currentClient, updatedClient);
    }

    // Criar registro persistente do recibo do pagamento em CONTAS_RECEBER
    const newReceiptRow = {
      id: `rec_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      CLIENTE_ID: currentClient?.id || currentClient?.['_id'] || '',
      CLIENTE_CPF: currentClient?.['CPF / CNPJ'] || currentClient?.['CPF'] || '',
      CLIENTE: currentClient?.['Nome Completo'] || currentClient?.['NOME'] || 'Cliente',
      NOME: currentClient?.['Nome Completo'] || currentClient?.['NOME'] || 'Cliente',
      DOCUMENTO: paymentOS ? `RECIBO - OS #${paymentOS}` : `RECIBO - PAGAMENTO`,
      DESCRICAO: paymentOS ? `Pagamento de OS #${paymentOS}` : `Pagamento Parcial / Geral do Débito`,
      VALOR: num.toFixed(2).replace('.', ','),
      valor: num,
      DATA_VENCIMENTO: paymentDate,
      DATA_RECEBIMENTO: paymentDate,
      DATA_PAGAMENTO: paymentDate,
      STATUS: 'Recebido',
      status: 'Recebido',
      MEIO_PAGAMENTO: paymentMethod,
      FORMA_PAGAMENTO: paymentMethod,
      VENDA_OS: paymentOS || '',
      OS: paymentOS || '',
      UNIDADE: currentClient?.['Cidade'] || currentClient?.['CIDADE'] || currentUser?.city || 'Cajati',
      CIDADE: currentClient?.['Cidade'] || currentClient?.['CIDADE'] || currentUser?.city || 'Cajati',
      OPERADOR: currentUser?.username || 'Caixa',
      OBSERVACOES: `Recibo emitido em ${new Date().toLocaleDateString('pt-BR')} via ${paymentMethod}.`
    };

    setLocalRegisteredPayments(prev => [newReceiptRow, ...prev]);

    if (onAddRow) {
      try {
        await onAddRow('CONTAS_RECEBER', newReceiptRow);
      } catch (err) {
        console.warn('Aviso ao registrar comprovante em CONTAS_RECEBER:', err);
      }
      try {
        await onAddRow('FLUXO_CAIXA', {
          id: `mov_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
          osNumero: paymentOS || '',
          tipo: 'RECEBIMENTO',
          dataHora: new Date().toISOString(),
          timestamp: Date.now(),
          data: paymentDate.includes('-') ? paymentDate.split('-').reverse().join('/') : paymentDate,
          DATA: paymentDate.includes('-') ? paymentDate.split('-').reverse().join('/') : paymentDate,
          hora: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
          HORA: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
          unidade: currentClient?.['Cidade'] || currentClient?.['CIDADE'] || currentUser?.city || 'Cajati',
          operador: currentUser?.username || 'Caixa',
          valor: num,
          formaPagamento: String(paymentMethod || 'DINHEIRO').toUpperCase(),
          motivo: paymentOS ? `Recebimento OS #${paymentOS} - ${currentClient?.['Nome Completo'] || 'Cliente'}` : `Recebimento Débito - ${currentClient?.['Nome Completo'] || 'Cliente'}`,
          cliente: currentClient?.['Nome Completo'] || 'Cliente',
          CLIENTE_ID: currentClient?.id || '',
          CLIENTE_CPF: currentClient?.['CPF / CNPJ'] || currentClient?.['CPF'] || '',
          CPF: currentClient?.['CPF / CNPJ'] || currentClient?.['CPF'] || ''
        });
      } catch (fcErr) {
        console.warn('Aviso ao registrar fluxo de caixa:', fcErr);
      }
    }

    // Se selecionado, dispara impressão automática do Recibo Oficial A4
    if (shouldPrintReceipt) {
      const payload = buildGeneralPaymentReceiptPayload({
        amount: num,
        osNumero: paymentOS,
        paymentDate,
        paymentMethod,
        clientData: currentClient,
        currentUser,
        saldoRestante: newDebt
      });
      setPrintReparcelamentoReceiptData(payload);
      setTimeout(() => {
        window.print();
      }, 300);
    }

    setIsRegisteringPayment(false);
    setPaymentAmount('');
    setPaymentOS('');
  };

  const handleSettleSingleInvoice = (inv) => {
    const n = new Date();
    setSettleModalInvoice(inv);
    setSettlePaymentDate(`${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`);
    const existingMethod = String(inv?.MEIO_PAGAMENTO || inv?.FORMA_PAGAMENTO || '').trim();
    setSettlePaymentMethod(existingMethod && !/boleto|carn[eê]/i.test(existingMethod) ? existingMethod : 'Dinheiro');
    setSettleCountInCash(true);
  };

  const handleConfirmSettleModal = async () => {
    if (!settleModalInvoice || isSubmittingSettle) return;
    setIsSubmittingSettle(true);
    const inv = settleModalInvoice;
    const val = parseCurrency(inv.VALOR || inv.valor);
    const osNum = inv.VENDA_OS || inv.OS || inv.venda_os || '';
    const effectiveMethod = settlePaymentMethod || 'Dinheiro';

    try {
      if (onRegisterPayment) {
        onRegisterPayment(val, osNum, inv, {
          paymentDate: settlePaymentDate,
          paymentMethod: effectiveMethod,
          countInCash: settleCountInCash
        });
        const currentDebt = parseCurrency(currentClient?.['Valor Devido']);
        const newDebt = Math.max(0, currentDebt - val);
        const newStatus = newDebt === 0 ? 'Em dia' : currentClient?.['Status de Pagamento'];
        setCurrentClient(prev => ({
          ...prev,
          'Valor Devido': newDebt.toFixed(2).replace('.', ','),
          'Status de Pagamento': newStatus
        }));
      } else {
        // (a) update installment in CONTAS_RECEBER to STATUS: 'Recebido' e sincroniza no FLUXO_CAIXA apenas se settleCountInCash for true
        const invWithMethod = {
          ...inv,
          MEIO_PAGAMENTO: effectiveMethod,
          FORMA_PAGAMENTO: effectiveMethod
        };
        await syncInstallmentPaymentDate({
          installmentRow: invWithMethod,
          newPaymentDate: settlePaymentDate || new Date().toISOString().split('T')[0],
          data,
          onUpdateRow,
          onAddRow,
          currentUser,
          contarNoCaixa: settleCountInCash
        });

        // (b) decrement client's 'Valor Devido' in CLIENTES_CADASTRADOS
        const currentDebt = parseCurrency(currentClient?.['Valor Devido']);
        const newDebt = Math.max(0, currentDebt - val);
        const newStatus = newDebt === 0 ? 'Em dia' : currentClient?.['Status de Pagamento'];
        const updatedClient = {
          ...currentClient,
          'Valor Devido': newDebt.toFixed(2).replace('.', ','),
          'Status de Pagamento': newStatus
        };
        if (onUpdateClient) {
          onUpdateClient({ oldRow: currentClient, newRow: updatedClient });
        } else if (onUpdateRow) {
          onUpdateRow('CLIENTES_CADASTRADOS', currentClient, updatedClient);
        }
        setCurrentClient(updatedClient);
      }

      // 🧾 Prepara e aciona a impressão do Recibo Oficial A4 de Quitação de Parcela
      const receiptPayload = buildInstallmentReceiptPayload(inv, val, settlePaymentDate);
      setPrintReparcelamentoReceiptData(receiptPayload);
      setSettleModalInvoice(null);
      setTimeout(() => {
        window.print();
      }, 300);
    } catch (err) {
      console.error('Erro ao registrar recebimento de parcela:', err);
      alert('Erro ao registrar quitação da parcela.');
    } finally {
      setIsSubmittingSettle(false);
    }
  };

  const handleConfirmSaleDelete = async () => {
    if (!saleDeleteModalData || isDeletingSale) return;
    setIsDeletingSale(true);
    try {
      if (onDeleteSale) {
        await onDeleteSale(saleDeleteModalData.index, saleDeleteDebtChoice);
      }
      setSaleDeleteModalData(null);
    } catch (err) {
      console.error('Erro ao excluir venda/OS:', err);
      alert('Erro ao excluir venda/OS.');
    } finally {
      setIsDeletingSale(false);
    }
  };

  const clientOSList = useMemo(() => {
    const list = new Set();
    const directOS = currentClient?.['numeroOS'] || currentClient?.['OS DA VENDA'] || currentClient?.['OS'] || currentClient?.['VENDA_OS'];
    if (directOS && String(directOS).trim() && String(directOS).trim() !== '—' && String(directOS).trim() !== '-' && String(directOS).trim() !== 'N/A') {
      list.add(String(directOS).trim());
    }
    if (clientHistory && Array.isArray(clientHistory)) {
      clientHistory.forEach(c => {
        const os = c['OS DA VENDA'] || c['OS'] || c['VENDA_OS'] || c['OS_VENDA'] || c['numeroOS'] || c['osNumber'] || c['Nº DA OS'];
        if (os && String(os).trim() && String(os).trim() !== '—' && String(os).trim() !== '-' && String(os).trim() !== 'N/A') {
          list.add(String(os).trim());
        }
      });
    }
    if (clientErpInvoices && Array.isArray(clientErpInvoices)) {
      clientErpInvoices.forEach(inv => {
        const os = inv.VENDA_OS || inv.venda_os || inv.OS || inv.os;
        if (os && String(os).trim() && String(os).trim() !== '—' && String(os).trim() !== '-' && String(os).trim() !== 'N/A') {
          list.add(String(os).trim());
        }
      });
    }
    return Array.from(list);
  }, [clientHistory, clientErpInvoices, currentClient]);

  const handleStatusToggle = () => {
    const currentStatus = realFinancials.statusReal || currentClient['Status de Pagamento'] || 'Em dia';
    const newStatus = currentStatus === 'Em dia' ? 'Inadimplente' : 'Em dia';
    if (onUpdateStatus) {
      onUpdateStatus(newStatus);
      return;
    }
    const updated = { ...currentClient, 'Status de Pagamento': newStatus };
    setCurrentClient(updated);
    if (onUpdateClient) onUpdateClient({ oldRow: currentClient, newRow: updated });
  };

  const handleEditChange = (e) => {
    let { name, value } = e.target;
    if (name === 'CPF / CNPJ' || name === 'Responsável CPF') {
      value = value.replace(/\D/g, '');
      if (value.length <= 11) {
        value = value.replace(/(\d{3})(\d)/, '$1.$2');
        value = value.replace(/(\d{3})(\d)/, '$1.$2');
        value = value.replace(/(\d{3})(\d{1,2})$/, '$1-$2');
      } else {
        value = value.replace(/^(\d{2})(\d)/, '$1.$2');
        value = value.replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3');
        value = value.replace(/\.(\d{3})(\d)/, '.$1/$2');
        value = value.replace(/(\d{4})(\d)/, '$1-$2');
      }
      value = value.slice(0, 18);
    } else if (name === 'WhatsApp' || name === 'Referência 1' || name === 'Referência 2' || name === 'Responsável WhatsApp' || name === 'Responsável Referência 1' || name === 'Responsável Referência 2') {
      value = value.replace(/\D/g, '');
      if (value.length > 0) {
        value = value.replace(/^(\d{2})(\d)/g, '($1) $2');
        value = value.replace(/(\d)(\d{4})$/, '$1-$2');
      }
      value = value.slice(0, 15);
    } else if (name === 'E-mail') {
      value = value.toLowerCase().replace(/\s/g, '');
    } else if (name === 'Instagram' || name === 'TikTok' || name === 'Responsável Instagram' || name === 'Responsável TikTok') {
      if (value.length > 0 && !value.startsWith('@')) {
        value = '@' + value.replace(/@/g, '');
      }
      if (value === '@') value = '';
    }
    setEditFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (isSavingEdit) return;

    const trimmedName = String(editFormData['Nome Completo'] || '').trim();
    if (!trimmedName) {
      alert('Informe o Nome Completo do cliente antes de salvar.');
      return;
    }

    const cliCpfDigits = String(editFormData['CPF / CNPJ'] || '').replace(/\D/g, '');
    if (cliCpfDigits.length > 0 && cliCpfDigits.length !== 11 && cliCpfDigits.length !== 14) {
      alert('CPF/CNPJ do cliente incompleto. Informe 11 dígitos (CPF) ou 14 dígitos (CNPJ), ou deixe em branco.');
      return;
    }
    const respCpfDigits = String(editFormData['Responsável CPF'] || '').replace(/\D/g, '');
    if (respCpfDigits.length > 0 && respCpfDigits.length !== 11 && respCpfDigits.length !== 14) {
      alert('CPF/CNPJ do Responsável incompleto. Informe 11 dígitos (CPF) ou 14 dígitos (CNPJ), ou deixe em branco.');
      return;
    }

    const effectiveClientsList = Array.isArray(clientsData) && clientsData.length > 0
      ? clientsData
      : (data?.CLIENTES_CADASTRADOS || []);
    const dupCheck = checkClientDuplicate(
      { ...editFormData, 'Nome Completo': trimmedName },
      currentClient,
      effectiveClientsList
    );
    if (dupCheck.isDuplicate) {
      alert(dupCheck.errorCpf || dupCheck.errorName);
      return;
    }

    const updated = buildSanitizedClientUpdate(currentClient, {
      ...editFormData,
      'Nome Completo': trimmedName
    });

    const payloadBytes = estimateFirestoreDocBytes(updated);
    if (payloadBytes > FIRESTORE_SAFE_DOC_BYTES) {
      const kb = Math.round(payloadBytes / 1024);
      alert(`Não foi possível salvar: o cadastro com os anexos ficou com ${kb} KB (limite seguro: 950 KB). Remova ou substitua algum documento/foto por um arquivo menor.`);
      return;
    }

    setIsSavingEdit(true);
    try {
      let saveResult = { ok: true, synced: true, queued: false };
      if (onUpdateClient) {
        const res = await onUpdateClient({ oldRow: currentClient, newRow: updated });
        if (res && typeof res === 'object') saveResult = res;
      } else if (onUpdateRow) {
        const res = await onUpdateRow('CLIENTES_CADASTRADOS', currentClient, updated);
        if (res && typeof res === 'object') saveResult = res;
      }

      if (saveResult.ok === false) {
        alert(saveResult.error || 'Erro ao salvar as alterações do cliente no banco de dados.');
        setIsSavingEdit(false);
        return;
      }

      setCurrentClient(updated);
      setEditFormData(extractClientEditFormValues(updated));

      if (saveResult.queued) {
        alert('Cadastro salvo localmente neste aparelho e enfileirado para sincronizar automaticamente assim que a conexão estabilizar.');
      }

      setEditSuccessMessage(true);
      setTimeout(() => {
        setEditSuccessMessage(false);
        setIsEditing(false);
      }, 1200);
    } catch (err) {
      console.error('Erro ao salvar edição no perfil do cliente:', err);
      alert(err?.message || 'Erro ao salvar as alterações do cliente. Tente novamente.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleAddSubmit = (e) => {
    e.preventDefault();
    if (onAddPurchase) {
      const pDate = newPurchase['DATA  DA VENDA'] || newPurchase['DATA DA VENDA'] || newPurchase['DATA'] || new Date().toISOString().split('T')[0];
      onAddPurchase({
        ...newPurchase,
        'DATA  DA VENDA': pDate,
        'DATA DA VENDA': pDate,
        'DATA_VENDA': pDate,
        'Data da Venda': pDate,
        'data_venda': pDate,
        'DATA': pDate,
        'NOME CLIENTE': currentClient['Nome Completo'] || currentClient['NOME'],
        'TELEFONE': currentClient['WhatsApp'] || ''
      });
    }
    setIsAddingPurchase(false);
    setNewPurchase({
      'DATA  DA VENDA': new Date().toISOString().split('T')[0],
      'PRODUTO': '',
      'VALOR TOTAL': '',
      'SITUAÇÃO': 'Pago',
      'OS DA VENDA': ''
    });
  };

  const modalContent = (
    <AnimatePresence>
      {isOpen && currentClient && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[9990] flex items-center justify-center p-4 sm:p-6 bg-slate-950/80 backdrop-blur-md overflow-y-auto custom-scrollbar"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 20 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-lg lg:max-w-4xl bg-[#0b1120] border border-white/10 rounded-2xl sm:rounded-[2rem] shadow-2xl overflow-hidden flex flex-col my-auto max-h-[90vh]"
          >
            {/* Header com Efeito Vidro */}
            <div className="relative p-4 sm:p-7 border-b border-white/5 bg-gradient-to-b from-white/5 to-transparent flex flex-col sm:flex-row gap-3 sm:gap-4 justify-between items-start sm:items-center z-10 shrink-0">
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 h-px bg-gradient-to-r from-transparent via-sky-500/50 to-transparent" />
              
              <div className="flex items-center gap-3 sm:gap-4 w-full">
                <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-sky-500/20 to-indigo-500/20 flex items-center justify-center border border-sky-500/30 shadow-[0_0_30px_rgba(56,189,248,0.15)] shrink-0">
                  {isEditing ? <Edit2 className="text-sky-400" size={22} /> : <User className="text-sky-400" size={24} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-lg sm:text-2xl md:text-3xl font-black text-white tracking-tight truncate">
                      {isEditing ? 'Editar Cadastro' : (currentClient['Nome Completo'] || currentClient['NOME'] || 'Cliente Sem Nome')}
                    </h2>
                    {isEditing ? (
                      <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-sky-500/20 text-sky-300 font-black border border-sky-500/30 shrink-0">
                        MODO EDIÇÃO
                      </span>
                    ) : (() => {
                      const osNum = currentClient?.['numeroOS'] || currentClient?.['OS DA VENDA'] || currentClient?.['OS'] || clientOSList[0];
                      if (osNum && osNum !== '—' && osNum !== '-') {
                        return (
                          <span className="font-mono font-black text-xs text-pink-400 bg-pink-500/15 border border-pink-500/30 px-2.5 py-0.5 rounded-full shadow-inner shrink-0 flex items-center gap-1">
                            <ClipboardList size={11} className="text-pink-400" />
                            {String(osNum).startsWith('#') ? osNum : `#${osNum}`}
                          </span>
                        );
                      }
                      return null;
                    })()}
                  </div>
                  <p className="text-xs text-slate-400 truncate mt-0.5">
                    {isEditing 
                      ? `Alterando informações de ${currentClient['Nome Completo'] || currentClient['NOME']}` 
                      : (currentClient['Cidade'] ? `${currentClient['Cidade']} • ` : '') + (currentClient['WhatsApp'] || 'Sem telefone')
                    }
                  </p>
                </div>
                
                <div className="flex items-center gap-2 shrink-0">
                  {!isEditing && (
                    <>
                      <button
                        type="button"
                        onClick={handlePrintProfile}
                        title="Imprimir Ficha Cadastral com Dados Pessoais e do Responsável"
                        className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-full text-xs font-black transition-all bg-sky-500/10 text-sky-400 border border-sky-500/30 hover:bg-sky-500/20 shadow-[0_0_15px_rgba(14,165,233,0.15)]"
                      >
                        <Printer size={13} />
                        <span className="hidden sm:inline">IMPRIMIR FICHA</span>
                      </button>

                      <button
                        onClick={handleStatusToggle}
                        title="Clique para alternar o status manualmente se necessário"
                        className={`flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-full text-xs font-black transition-all border ${
                          realFinancials.statusReal === 'Em dia'
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20 shadow-[0_0_15px_rgba(16,185,129,0.15)]'
                            : realFinancials.statusReal === 'Pendente'
                            ? 'bg-amber-500/10 text-amber-400 border-amber-500/30 hover:bg-amber-500/20 shadow-[0_0_15px_rgba(245,158,11,0.15)]'
                            : 'bg-rose-500/10 text-rose-400 border-rose-500/30 hover:bg-rose-500/20 shadow-[0_0_15px_rgba(244,63,94,0.15)]'
                        }`}
                      >
                        {realFinancials.statusReal === 'Em dia' ? <CheckCircle size={13}/> : <AlertTriangle size={13}/>}
                        <span className="hidden sm:inline">{realFinancials.statusReal.toUpperCase()}</span>
                      </button>
                    </>
                  )}

                  <button onClick={onClose} className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 rounded-full transition-all bg-white/5 border border-white/10">
                    <X size={18} />
                  </button>
                </div>
              </div>
            </div>

            {/* Mensagem de Sucesso */}
            {editSuccessMessage && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-emerald-500/15 border-b border-emerald-500/30 px-6 py-3 text-emerald-300 text-xs font-bold flex items-center gap-2"
              >
                <CheckCircle size={16} className="text-emerald-400" />
                <span>Cadastro atualizado com sucesso no sistema e sincronizado com a nuvem!</span>
              </motion.div>
            )}

            {/* Body */}
            <div className="p-4 sm:p-8 overflow-y-auto custom-scrollbar bg-black/20 flex-1 space-y-6 erp-scroll">

              {/* ─── MODO EDIÇÃO INTERNO NO MODAL ─── */}
              {isEditing ? (
                <form onSubmit={handleSaveEdit} className="space-y-6">
                  
                  {/* Seção 1: Dados Pessoais */}
                  <div className="space-y-4 p-5 rounded-2xl bg-white/5 border border-white/10">
                    <h4 className="text-xs font-black uppercase tracking-widest text-sky-400 flex items-center gap-2 border-b border-white/10 pb-2">
                      <User size={14} /> 1. Dados Pessoais
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5 md:col-span-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Nome Completo *</label>
                        <input
                          type="text"
                          name="Nome Completo"
                          required
                          value={editFormData['Nome Completo'] || ''}
                          onChange={handleEditChange}
                          placeholder="Ex: Yasmin Oliveira"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Data de Nascimento</label>
                        <input
                          type="date"
                          name="Data de Nascimento"
                          value={editFormData['Data de Nascimento'] || ''}
                          onChange={handleEditChange}
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">CPF / CNPJ</label>
                        <input
                          type="text"
                          name="CPF / CNPJ"
                          value={editFormData['CPF / CNPJ'] || ''}
                          onChange={handleEditChange}
                          placeholder="000.000.000-00"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Documento RG</label>
                        <input
                          type="text"
                          name="RG"
                          value={editFormData['RG'] || ''}
                          onChange={handleEditChange}
                          placeholder="RG do cliente"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">WhatsApp / Telefone</label>
                        <input
                          type="text"
                          name="WhatsApp"
                          value={editFormData['WhatsApp'] || ''}
                          onChange={handleEditChange}
                          placeholder="(00) 00000-0000"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>

                      {/* Anexo: Foto do Documento do Cliente */}
                      <div className="md:col-span-2 pt-1">
                        <DocumentAttachmentInput
                          label="Foto do Documento do Cliente (RG / CPF / CNH)"
                          helperText="Anexe foto nítida do documento oficial com foto do titular"
                          value={editFormData['Foto Documento Cliente']}
                          onChange={(val) => setEditFormData(prev => ({ ...prev, 'Foto Documento Cliente': val }))}
                          accentColor="indigo"
                          clientName={editFormData['Nome Completo'] || ''}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Seção 2: Contato, Redes & Referências */}
                  <div className="space-y-4 p-5 rounded-2xl bg-white/5 border border-white/10">
                    <h4 className="text-xs font-black uppercase tracking-widest text-emerald-400 flex items-center gap-2 border-b border-white/10 pb-2">
                      <Phone size={14} /> 2. Contato &amp; Redes Sociais
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">E-mail</label>
                        <input
                          type="email"
                          name="E-mail"
                          value={editFormData['E-mail'] || ''}
                          onChange={handleEditChange}
                          placeholder="email@exemplo.com"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                          <InstagramIcon size={12} className="text-pink-400" /> Instagram
                        </label>
                        <input
                          type="text"
                          name="Instagram"
                          value={editFormData['Instagram'] || ''}
                          onChange={handleEditChange}
                          placeholder="@usuario"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-pink-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                          <FacebookIcon size={12} className="text-blue-400" /> Facebook
                        </label>
                        <input
                          type="text"
                          name="Facebook"
                          value={editFormData['Facebook'] || ''}
                          onChange={handleEditChange}
                          placeholder="Nome ou link"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                          <TikTokIcon size={12} className="text-rose-400" /> TikTok
                        </label>
                        <input
                          type="text"
                          name="TikTok"
                          value={editFormData['TikTok'] || ''}
                          onChange={handleEditChange}
                          placeholder="@usuario"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-rose-400/50"
                        />
                      </div>
                      {/* Referência 1 do Cliente */}
                      <div className="md:col-span-2 p-3 rounded-xl bg-black/30 border border-white/5 space-y-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-teal-400">Referência 1 (Contato Pessoal)</span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Nome da Pessoa</label>
                            <input
                              type="text"
                              name="Nome Referência 1"
                              value={editFormData['Nome Referência 1'] || ''}
                              onChange={handleEditChange}
                              placeholder="Nome da pessoa"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Telefone</label>
                            <input
                              type="text"
                              name="Referência 1"
                              value={editFormData['Referência 1'] || ''}
                              onChange={handleEditChange}
                              placeholder="(00) 00000-0000"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Parentesco</label>
                            <input
                              type="text"
                              name="Parentesco Ref. 1"
                              value={editFormData['Parentesco Ref. 1'] || ''}
                              onChange={handleEditChange}
                              placeholder="Ex: Mãe, Esposo(a)"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Referência 2 do Cliente */}
                      <div className="md:col-span-2 p-3 rounded-xl bg-black/30 border border-white/5 space-y-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-teal-400">Referência 2 (Contato Pessoal)</span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Nome da Pessoa</label>
                            <input
                              type="text"
                              name="Nome Referência 2"
                              value={editFormData['Nome Referência 2'] || ''}
                              onChange={handleEditChange}
                              placeholder="Nome da pessoa"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Telefone</label>
                            <input
                              type="text"
                              name="Referência 2"
                              value={editFormData['Referência 2'] || ''}
                              onChange={handleEditChange}
                              placeholder="(00) 00000-0000"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Parentesco</label>
                            <input
                              type="text"
                              name="Parentesco Ref. 2"
                              value={editFormData['Parentesco Ref. 2'] || ''}
                              onChange={handleEditChange}
                              placeholder="Ex: Pai, Amigo(a)"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Seção 3: Endereço Residencial */}
                  <div className="space-y-4 p-5 rounded-2xl bg-white/5 border border-white/10">
                    <h4 className="text-xs font-black uppercase tracking-widest text-violet-400 flex items-center gap-2 border-b border-white/10 pb-2">
                      <MapPin size={14} /> 3. Endereço Residencial
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                      <div className="space-y-1.5 md:col-span-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">CEP</label>
                        <input
                          type="text"
                          name="CEP"
                          value={editFormData['CEP'] || ''}
                          onChange={handleEditChange}
                          placeholder="00000-000"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5 md:col-span-3">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Rua / Logradouro</label>
                        <input
                          type="text"
                          name="Rua"
                          value={editFormData['Rua'] || ''}
                          onChange={handleEditChange}
                          placeholder="Rua / Avenida"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5 md:col-span-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Número</label>
                        <input
                          type="text"
                          name="Número"
                          value={editFormData['Número'] || ''}
                          onChange={handleEditChange}
                          placeholder="Nº"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5 md:col-span-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Bairro</label>
                        <input
                          type="text"
                          name="Bairro"
                          value={editFormData['Bairro'] || ''}
                          onChange={handleEditChange}
                          placeholder="Bairro"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5 md:col-span-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Cidade</label>
                        <input
                          type="text"
                          name="Cidade"
                          value={editFormData['Cidade'] || ''}
                          onChange={handleEditChange}
                          placeholder="Cidade"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5 md:col-span-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Estado (UF)</label>
                        <input
                          type="text"
                          name="Estado"
                          value={editFormData['Estado'] || ''}
                          onChange={handleEditChange}
                          placeholder="SP"
                          maxLength={2}
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50 uppercase"
                        />
                      </div>

                      {/* Anexo: Foto do Comprovante de Residência do Cliente */}
                      <div className="md:col-span-4 pt-1">
                        <DocumentAttachmentInput
                          label="Foto do Comprovante de Residência / Endereço do Cliente"
                          helperText="Anexe foto legível de conta de consumo ou correspondência recente"
                          value={editFormData['Foto Comprovante Residência Cliente']}
                          onChange={(val) => setEditFormData(prev => ({ ...prev, 'Foto Comprovante Residência Cliente': val }))}
                          accentColor="violet"
                          clientName={editFormData['Nome Completo'] || ''}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Seção 4: Responsável */}
                  <div className="space-y-4 p-5 rounded-2xl bg-white/5 border border-white/10">
                    <h4 className="text-xs font-black uppercase tracking-widest text-amber-400 flex items-center gap-2 border-b border-white/10 pb-2">
                      <UserCheck size={14} /> 4. Dados do Responsável (Opcional)
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5 md:col-span-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Nome do Responsável</label>
                        <input
                          type="text"
                          name="Responsável Nome"
                          value={editFormData['Responsável Nome'] || ''}
                          onChange={handleEditChange}
                          placeholder="Nome do Responsável"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">CPF do Responsável</label>
                        <input
                          type="text"
                          name="Responsável CPF"
                          value={editFormData['Responsável CPF'] || ''}
                          onChange={handleEditChange}
                          placeholder="000.000.000-00"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">WhatsApp do Responsável</label>
                        <input
                          type="text"
                          name="Responsável WhatsApp"
                          value={editFormData['Responsável WhatsApp'] || ''}
                          onChange={handleEditChange}
                          placeholder="(00) 00000-0000"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Data de Nascimento (Responsável)</label>
                        <input
                          type="date"
                          name="Responsável Data de Nascimento"
                          value={editFormData['Responsável Data de Nascimento'] || ''}
                          onChange={handleEditChange}
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">RG do Responsável</label>
                        <input
                          type="text"
                          name="Responsável RG"
                          value={editFormData['Responsável RG'] || ''}
                          onChange={handleEditChange}
                          placeholder="00.000.000-0"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">CEP (Responsável)</label>
                        <input
                          type="text"
                          name="Responsável CEP"
                          value={editFormData['Responsável CEP'] || ''}
                          onChange={handleEditChange}
                          placeholder="00000-000"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Rua / Logradouro (Responsável)</label>
                        <input
                          type="text"
                          name="Responsável Rua"
                          value={editFormData['Responsável Rua'] || ''}
                          onChange={handleEditChange}
                          placeholder="Endereço do Responsável"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Número (Responsável)</label>
                        <input
                          type="text"
                          name="Responsável Número"
                          value={editFormData['Responsável Número'] || ''}
                          onChange={handleEditChange}
                          placeholder="Nº"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Bairro (Responsável)</label>
                        <input
                          type="text"
                          name="Responsável Bairro"
                          value={editFormData['Responsável Bairro'] || ''}
                          onChange={handleEditChange}
                          placeholder="Bairro"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Cidade (Responsável)</label>
                        <input
                          type="text"
                          name="Responsável Cidade"
                          value={editFormData['Responsável Cidade'] || ''}
                          onChange={handleEditChange}
                          placeholder="Cidade"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Estado / UF (Responsável)</label>
                        <input
                          type="text"
                          name="Responsável Estado"
                          value={editFormData['Responsável Estado'] || ''}
                          onChange={handleEditChange}
                          placeholder="SP"
                          maxLength={2}
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white uppercase focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                          <InstagramIcon size={12} className="text-pink-400" /> Resp. Instagram
                        </label>
                        <input
                          type="text"
                          name="Responsável Instagram"
                          value={editFormData['Responsável Instagram'] || ''}
                          onChange={handleEditChange}
                          placeholder="@usuario"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-pink-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                          <FacebookIcon size={12} className="text-blue-400" /> Resp. Facebook
                        </label>
                        <input
                          type="text"
                          name="Responsável Facebook"
                          value={editFormData['Responsável Facebook'] || ''}
                          onChange={handleEditChange}
                          placeholder="Nome ou link"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1">
                          <TikTokIcon size={12} className="text-rose-400" /> Resp. TikTok
                        </label>
                        <input
                          type="text"
                          name="Responsável TikTok"
                          value={editFormData['Responsável TikTok'] || ''}
                          onChange={handleEditChange}
                          placeholder="@usuario"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-rose-400/50"
                        />
                      </div>

                      {/* Referência 1 do Responsável */}
                      <div className="md:col-span-2 p-3 rounded-xl bg-black/30 border border-white/5 space-y-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">Referência 1 (Responsável)</span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Nome da Pessoa</label>
                            <input
                              type="text"
                              name="Responsável Nome Referência 1"
                              value={editFormData['Responsável Nome Referência 1'] || ''}
                              onChange={handleEditChange}
                              placeholder="Nome da pessoa"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Telefone</label>
                            <input
                              type="text"
                              name="Responsável Referência 1"
                              value={editFormData['Responsável Referência 1'] || ''}
                              onChange={handleEditChange}
                              placeholder="(00) 00000-0000"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Parentesco</label>
                            <input
                              type="text"
                              name="Responsável Parentesco Ref. 1"
                              value={editFormData['Responsável Parentesco Ref. 1'] || ''}
                              onChange={handleEditChange}
                              placeholder="Ex: Mãe, Esposo(a)"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Referência 2 do Responsável */}
                      <div className="md:col-span-2 p-3 rounded-xl bg-black/30 border border-white/5 space-y-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">Referência 2 (Responsável)</span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Nome da Pessoa</label>
                            <input
                              type="text"
                              name="Responsável Nome Referência 2"
                              value={editFormData['Responsável Nome Referência 2'] || ''}
                              onChange={handleEditChange}
                              placeholder="Nome da pessoa"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Telefone</label>
                            <input
                              type="text"
                              name="Responsável Referência 2"
                              value={editFormData['Responsável Referência 2'] || ''}
                              onChange={handleEditChange}
                              placeholder="(00) 00000-0000"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-1">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Parentesco</label>
                            <input
                              type="text"
                              name="Responsável Parentesco Ref. 2"
                              value={editFormData['Responsável Parentesco Ref. 2'] || ''}
                              onChange={handleEditChange}
                              placeholder="Ex: Pai, Amigo(a)"
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500/50"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Anexos: Documento e Comprovante do Responsável */}
                      <div className="md:col-span-2 pt-1">
                        <DocumentAttachmentInput
                          label="Foto do Documento do Responsável (RG / CPF / CNH)"
                          helperText="Anexe documento oficial com foto do responsável"
                          value={editFormData['Foto Documento Responsável']}
                          onChange={(val) => setEditFormData(prev => ({ ...prev, 'Foto Documento Responsável': val }))}
                          accentColor="sky"
                          clientName={editFormData['Responsável Nome'] || ''}
                        />
                      </div>
                      <div className="md:col-span-2 pt-1">
                        <DocumentAttachmentInput
                          label="Foto do Comprovante de Residência do Responsável"
                          helperText="Anexe comprovante de endereço do responsável"
                          value={editFormData['Foto Comprovante Residência Responsável']}
                          onChange={(val) => setEditFormData(prev => ({ ...prev, 'Foto Comprovante Residência Responsável': val }))}
                          accentColor="teal"
                          clientName={editFormData['Responsável Nome'] || ''}
                        />
                      </div>
                      <div className="md:col-span-2 pt-1">
                        <DocumentAttachmentInput
                          label="Foto / PDF da Receita Médica"
                          helperText="Anexe a foto ou PDF da receita oftalmológica do cliente"
                          value={editFormData['Foto da Receita'] || ''}
                          onChange={(val) => setEditFormData(prev => ({ ...prev, 'Foto da Receita': val }))}
                          accentColor="amber"
                          clientName={editFormData['Nome Completo'] || ''}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Seção 5: Dados Ópticos & Financeiro */}
                  <div className="space-y-4 p-5 rounded-2xl bg-white/5 border border-white/10">
                    <h4 className="text-xs font-black uppercase tracking-widest text-rose-400 flex items-center gap-2 border-b border-white/10 pb-2">
                      <CreditCard size={14} /> 5. Situação Financeira &amp; Preferências
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Status de Pagamento</label>
                        <select
                          name="Status de Pagamento"
                          value={editFormData['Status de Pagamento'] || 'Em dia'}
                          onChange={handleEditChange}
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        >
                          <option value="Em dia">✅ Em dia</option>
                          <option value="Pendente">🕒 Pendente</option>
                          <option value="Inadimplente">⚠️ Inadimplente</option>
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Saldo Devedor (R$)</label>
                        <input
                          type="text"
                          name="Valor Devido"
                          value={editFormData['Valor Devido'] || ''}
                          onChange={handleEditChange}
                          placeholder="0,00"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">Data de Vencimento</label>
                        <input
                          type="date"
                          name="Data de Vencimento"
                          value={editFormData['Data de Vencimento'] || ''}
                          onChange={handleEditChange}
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500/50"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Ações da Edição */}
                  <div className="flex items-center justify-between pt-4 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => setIsEditing(false)}
                      className="px-6 py-2.5 rounded-xl text-sm font-bold text-slate-400 hover:text-white hover:bg-white/5 transition-all flex items-center gap-2"
                    >
                      <ArrowLeft size={16} /> Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingEdit}
                      className="px-7 py-2.5 bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 disabled:opacity-60 text-white rounded-xl font-black text-sm transition-all shadow-lg shadow-sky-500/25 flex items-center gap-2"
                    >
                      <Save size={16} /> {isSavingEdit ? 'Salvando...' : 'Salvar Alterações'}
                    </button>
                  </div>
                </form>
              ) : (
                /* ─── MODO VISUALIZAÇÃO PADRÃO DO PERFIL ─── */
                <>
                  {/* Cards de Resumo Formatados */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5 mb-6">
                    <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col justify-center hover:border-amber-500/30 transition-all">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1.5">
                        <CreditCard size={13} className="text-amber-400"/> CPF / CNPJ
                      </p>
                      <p className="text-sm font-black text-white tracking-tight whitespace-nowrap overflow-hidden text-ellipsis">
                        {formatCPF_CNPJ(currentClient['CPF / CNPJ'] || currentClient['CPF'])}
                      </p>
                    </div>

                    <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col justify-center hover:border-blue-500/30 transition-all">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1.5">
                        <CreditCard size={13} className="text-blue-400"/> Documento RG
                      </p>
                      <p className="text-sm font-black text-white tracking-tight whitespace-nowrap overflow-hidden text-ellipsis">
                        {formatRG(currentClient['RG'] || currentClient['rg'])}
                      </p>
                    </div>

                    <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col justify-center hover:border-emerald-500/30 transition-all">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1.5">
                        <User size={13} className="text-emerald-400"/> Responsável
                      </p>
                      <p className="text-sm font-bold text-slate-200 truncate">
                        {currentClient['Responsável Nome'] || currentClient['Responsável'] || 'Titular da Conta'}
                      </p>
                    </div>

                    <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col justify-center hover:border-pink-500/30 transition-all">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1.5">
                        <Calendar size={13} className="text-pink-400"/> Vencimento
                      </p>
                      <p className="text-sm font-bold text-slate-200">
                        {currentClient['Data de Vencimento'] || currentClient['Vencimento'] || '—'}
                      </p>
                    </div>

                    <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col justify-center hover:border-cyan-500/30 transition-all">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1.5">
                        <Activity size={13} className="text-cyan-400"/> Lente Atual
                      </p>
                      <p className="text-sm font-bold text-slate-200 truncate">
                        {currentClient['Marca de Lente'] || currentClient['Lente'] || '—'}
                      </p>
                    </div>

                    <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col justify-center hover:border-indigo-500/30 transition-all">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1.5">
                        <ShoppingBag size={13} className="text-indigo-400"/> Total de Compras
                      </p>
                      <p className="text-sm font-black text-indigo-300">
                        {clientHistory.length} {clientHistory.length === 1 ? 'pedido' : 'pedidos'}
                      </p>
                    </div>

                    <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col justify-center hover:border-fuchsia-500/30 transition-all">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1.5">
                        <ClipboardList size={13} className="text-fuchsia-400"/> Nº da OS
                      </p>
                      <p className="text-sm font-black text-fuchsia-300 font-mono tracking-tight truncate">
                        {currentClient['numeroOS'] || currentClient['OS DA VENDA'] || currentClient['OS'] || clientOSList[0] || '—'}
                      </p>
                    </div>

                    <div className="col-span-1 sm:col-span-2 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-0.5 flex items-center gap-1.5">
                          <DollarSign size={13} className="text-emerald-400"/> Saldo Devedor em Aberto (ERP)
                        </p>
                        <p className={`text-xl font-bold font-mono tracking-tight ${realFinancials.saldoDevedorReal > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                          R$ {formatMoney(realFinancials.saldoDevedorReal)}
                        </p>
                        {realFinancials.totalRecebidoReal > 0 && (
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Total já quitado: <span className="text-emerald-400 font-bold font-mono">R$ {formatMoney(realFinancials.totalRecebidoReal)}</span>
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {realFinancials.saldoDevedorReal > 0 ? (
                          <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                            realFinancials.statusReal === 'Inadimplente'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          }`}>
                            {realFinancials.statusReal === 'Inadimplente' ? 'Débito Vencido' : 'Parcelas em Aberto'}
                          </span>
                        ) : (
                          <span className="px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            100% Em Dia
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Redes Sociais & Contato Direto do Cliente */}
                  <div className="bg-white/5 border border-white/10 rounded-2xl p-5 mb-6">
                    <div className="flex items-center justify-between mb-3 border-b border-white/10 pb-2">
                      <h4 className="text-xs font-black uppercase tracking-widest text-pink-400 flex items-center gap-2">
                        <InstagramIcon size={14} className="text-pink-400" /> Redes Sociais &amp; Contato Direto
                      </h4>
                      <button
                        type="button"
                        onClick={handleEnterEditMode}
                        className="text-[11px] font-bold text-slate-400 hover:text-white flex items-center gap-1 transition-colors"
                      >
                        <Edit2 size={12} /> Editar Redes
                      </button>
                    </div>
                    <SocialMediaButtons client={currentClient} variant="cards" onEditSocial={handleEnterEditMode} />
                  </div>

                  {/* Informações Complementares: Endereço & Responsável */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                    {/* Endereço do Cliente */}
                    <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
                      <h4 className="text-xs font-black uppercase tracking-widest text-violet-400 flex items-center gap-2 mb-3">
                        <MapPin size={14} /> Endereço Residencial do Cliente
                      </h4>
                      <div className="text-sm text-slate-300 space-y-1.5">
                        <p><span className="text-slate-500 font-bold">Logradouro:</span> <span className="text-white font-medium">{currentClient['Rua'] ? `${currentClient['Rua']}, Nº ${currentClient['Número'] || 'S/N'}` : 'Não informado'}</span></p>
                        <p><span className="text-slate-500 font-bold">Bairro:</span> <span className="text-slate-200">{currentClient['Bairro'] || '—'}</span></p>
                        <p><span className="text-slate-500 font-bold">Cidade/UF:</span> <span className="text-slate-200">{currentClient['Cidade'] ? `${currentClient['Cidade']} - ${currentClient['Estado'] || 'SP'}` : '—'} {currentClient['CEP'] ? `(CEP: ${currentClient['CEP']})` : ''}</span></p>
                      </div>

                      {/* Pessoas de Referência do Cliente */}
                      {(currentClient['Nome Referência 1'] || currentClient['Referência 1'] || currentClient['Nome Referência 2'] || currentClient['Referência 2']) && (
                        <div className="pt-3 border-t border-white/10 mt-3 space-y-2">
                          <p className="text-xs font-bold text-teal-400 flex items-center gap-1.5">
                            <Users size={13} /> Pessoas de Referência (Cliente):
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                            {(currentClient['Nome Referência 1'] || currentClient['Referência 1']) && (
                              <div className="bg-white/[0.03] border border-white/5 rounded-xl p-2.5">
                                <span className="text-[10px] font-black uppercase tracking-wider text-teal-400/80 block">Ref. 1</span>
                                <div className="font-bold text-white text-sm truncate">
                                  {currentClient['Nome Referência 1'] || 'Pessoa não nomeada'}
                                </div>
                                <div className="flex items-center gap-1.5 mt-1 text-slate-300">
                                  <Phone size={11} className="text-teal-400 shrink-0" />
                                  <span className="truncate">{currentClient['Referência 1'] || 'Sem tel.'}</span>
                                  {currentClient['Parentesco Ref. 1'] && (
                                    <span className="text-[10px] bg-teal-500/20 text-teal-300 px-1.5 py-0.5 rounded font-bold ml-auto shrink-0">
                                      {currentClient['Parentesco Ref. 1']}
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                            {(currentClient['Nome Referência 2'] || currentClient['Referência 2']) && (
                              <div className="bg-white/[0.03] border border-white/5 rounded-xl p-2.5">
                                <span className="text-[10px] font-black uppercase tracking-wider text-teal-400/80 block">Ref. 2</span>
                                <div className="font-bold text-white text-sm truncate">
                                  {currentClient['Nome Referência 2'] || 'Pessoa não nomeada'}
                                </div>
                                <div className="flex items-center gap-1.5 mt-1 text-slate-300">
                                  <Phone size={11} className="text-teal-400 shrink-0" />
                                  <span className="truncate">{currentClient['Referência 2'] || 'Sem tel.'}</span>
                                  {currentClient['Parentesco Ref. 2'] && (
                                    <span className="text-[10px] bg-teal-500/20 text-teal-300 px-1.5 py-0.5 rounded font-bold ml-auto shrink-0">
                                      {currentClient['Parentesco Ref. 2']}
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Cadastro do Responsável */}
                    <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
                      <h4 className="text-xs font-black uppercase tracking-widest text-sky-400 flex items-center gap-2 mb-3">
                        <User size={14} /> Dados do Responsável
                      </h4>
                      {(currentClient['Responsável Nome'] || currentClient['Responsável']) ? (
                        <div className="text-sm text-slate-300 space-y-1.5">
                          <p><span className="text-slate-500 font-bold">Nome:</span> <span className="text-white font-bold">{currentClient['Responsável Nome'] || currentClient['Responsável']}</span></p>
                          {currentClient['Responsável Data de Nascimento'] && (
                            <p><span className="text-slate-500 font-bold">Nascimento:</span> {currentClient['Responsável Data de Nascimento']}</p>
                          )}
                          <p>
                            <span className="text-slate-500 font-bold">CPF:</span> <span className="text-slate-200 font-medium">{formatCPF_CNPJ(currentClient['Responsável CPF'])}</span>
                            <span className="text-slate-500 font-bold ml-3">RG:</span> <span className="text-slate-200 font-medium">{formatRG(currentClient['Responsável RG'])}</span>
                          </p>
                          <p><span className="text-slate-500 font-bold">WhatsApp:</span> <span className="text-emerald-400 font-medium">{currentClient['Responsável WhatsApp'] || '—'}</span></p>
                          {(currentClient['Responsável Referência 1'] || currentClient['Responsável Referência 2'] || currentClient['Responsável Nome Referência 1'] || currentClient['Responsável Nome Referência 2']) && (
                            <div className="pt-3 border-t border-white/10 mt-3 space-y-2">
                              <p className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                                <Users size={13} /> Pessoas de Referência (Responsável):
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                {(currentClient['Responsável Nome Referência 1'] || currentClient['Responsável Referência 1']) && (
                                  <div className="bg-white/[0.03] border border-white/5 rounded-xl p-2.5">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-400/80 block">Ref. 1</span>
                                    <div className="font-bold text-white text-sm truncate">
                                      {currentClient['Responsável Nome Referência 1'] || 'Pessoa não nomeada'}
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-1 text-slate-300">
                                      <Phone size={11} className="text-amber-400 shrink-0" />
                                      <span className="truncate">{currentClient['Responsável Referência 1'] || 'Sem tel.'}</span>
                                      {currentClient['Responsável Parentesco Ref. 1'] && (
                                        <span className="text-[10px] bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded font-bold ml-auto shrink-0">
                                          {currentClient['Responsável Parentesco Ref. 1']}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                )}
                                {(currentClient['Responsável Nome Referência 2'] || currentClient['Responsável Referência 2']) && (
                                  <div className="bg-white/[0.03] border border-white/5 rounded-xl p-2.5">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-400/80 block">Ref. 2</span>
                                    <div className="font-bold text-white text-sm truncate">
                                      {currentClient['Responsável Nome Referência 2'] || 'Pessoa não nomeada'}
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-1 text-slate-300">
                                      <Phone size={11} className="text-amber-400 shrink-0" />
                                      <span className="truncate">{currentClient['Responsável Referência 2'] || 'Sem tel.'}</span>
                                      {currentClient['Responsável Parentesco Ref. 2'] && (
                                        <span className="text-[10px] bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded font-bold ml-auto shrink-0">
                                          {currentClient['Responsável Parentesco Ref. 2']}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                          {(currentClient['Responsável Instagram'] || currentClient['Responsável Facebook'] || currentClient['Responsável TikTok']) && (
                            <div className="pt-3 border-t border-white/10 mt-3 space-y-1.5">
                              <span className="text-[10px] font-bold text-slate-400 block uppercase">Redes do Responsável:</span>
                              <SocialMediaButtons
                                client={{
                                  'Instagram': currentClient['Responsável Instagram'],
                                  'Facebook': currentClient['Responsável Facebook'],
                                  'TikTok': currentClient['Responsável TikTok'],
                                  'WhatsApp': currentClient['Responsável WhatsApp']
                                }}
                                variant="pills"
                              />
                            </div>
                          )}
                          {currentClient['Responsável Rua'] && (
                            <p className="pt-2"><span className="text-slate-500 font-bold">Endereço:</span> {`${currentClient['Responsável Rua']}, ${currentClient['Responsável Número'] || 'S/N'} - ${currentClient['Responsável Bairro'] || ''}, ${currentClient['Responsável Cidade'] || ''}/${currentClient['Responsável Estado'] || ''}`}</p>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 italic mt-2">Nenhum responsável cadastrado para este cliente.</p>
                      )}
                    </div>
                  </div>

                  {/* ─── DOCUMENTOS & COMPROVANTES ANEXADOS (AUDITORIA / ADMIN) ─── */}
                  <div className="bg-white/5 border border-white/10 rounded-2xl p-5 mb-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3 mb-4">
                      <div>
                        <h4 className="text-sm font-black uppercase tracking-widest text-slate-200 flex items-center gap-2">
                          <ShieldCheck size={16} className="text-sky-400" />
                          Documentos &amp; Comprovantes Anexados
                        </h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Conferência de identidade e residência do cliente e responsável pelos administradores.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleEnterEditMode}
                        className="self-start sm:self-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/20 text-xs font-bold transition-all"
                      >
                        <Edit2 size={13} /> Gerenciar Anexos
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Documento do Cliente */}
                      <DocumentAttachmentInput
                        label="Foto do Documento do Cliente (RG / CPF / CNH)"
                        helperText="Documento oficial de identificação do titular"
                        value={currentClient['Foto Documento Cliente'] || currentClient['fotoDocumentoCliente']}
                        onChange={(val) => handleInlineDocumentChange('Foto Documento Cliente', val)}
                        accentColor="indigo"
                        clientName={currentClient['Nome Completo'] || currentClient['NOME'] || ''}
                      />

                      {/* Comprovante de Residência do Cliente */}
                      <DocumentAttachmentInput
                        label="Foto do Comprovante de Residência (Cliente)"
                        helperText="Conta de consumo ou correspondência com endereço"
                        value={currentClient['Foto Comprovante Residência Cliente'] || currentClient['fotoComprovanteResidenciaCliente']}
                        onChange={(val) => handleInlineDocumentChange('Foto Comprovante Residência Cliente', val)}
                        accentColor="violet"
                        clientName={currentClient['Nome Completo'] || currentClient['NOME'] || ''}
                      />

                      {/* Documento do Responsável */}
                      <DocumentAttachmentInput
                        label="Foto do Documento do Responsável (RG / CPF / CNH)"
                        helperText="Documento do responsável legal / tutor"
                        value={currentClient['Foto Documento Responsável'] || currentClient['fotoDocumentoResponsavel']}
                        onChange={(val) => handleInlineDocumentChange('Foto Documento Responsável', val)}
                        accentColor="sky"
                        clientName={currentClient['Responsável Nome'] || currentClient['RESPONSAVEL'] || ''}
                      />

                      {/* Comprovante de Residência do Responsável */}
                      <DocumentAttachmentInput
                        label="Foto do Comprovante de Residência (Responsável)"
                        helperText="Comprovante de endereço do responsável"
                        value={currentClient['Foto Comprovante Residência Responsável'] || currentClient['fotoComprovanteResidenciaResponsavel']}
                        onChange={(val) => handleInlineDocumentChange('Foto Comprovante Residência Responsável', val)}
                        accentColor="teal"
                        clientName={currentClient['Responsável Nome'] || currentClient['RESPONSAVEL'] || ''}
                      />

                      {/* Receita Médica (Foto ou PDF) */}
                      <div className="md:col-span-2">
                        <DocumentAttachmentInput
                          label="Foto / PDF da Receita Médica"
                          helperText="Receita oftalmológica do cliente (JPG, PNG ou PDF)"
                          value={currentClient['Foto da Receita'] || currentClient['RECEITA_FOTO'] || currentClient['FOTO_RECEITA'] || currentClient['fotoReceita'] || ''}
                          onChange={(val) => handleInlineDocumentChange('Foto da Receita', val)}
                          accentColor="amber"
                          clientName={currentClient['Nome Completo'] || currentClient['NOME'] || ''}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Histórico de Compras */}
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-black flex items-center gap-2"><ShoppingBag className="text-sky-400" size={18}/> Histórico de Compras</h3>
                  </div>

                  {/* Timeline de Histórico */}
                  {(localHistory && localHistory.length > 0) ? (
                    <div className="space-y-4 mb-6">
                      {localHistory.map((compra, index) => {
                        const dt = compra['DATA  DA VENDA'] || compra['DATA'] || compra['DATA ENTREGA ÓCULOS'] || 'Data Desconhecida';
                        const formatDt = dt instanceof Date ? dt.toLocaleDateString('pt-BR') : typeof dt === 'number' && dt > 30000 ? new Date((dt - 25569) * 86400 * 1000).toLocaleDateString('pt-BR') : dt;
                        const statusOS = compra['STATUS_OS'] || compra['SITUAÇÃO'] || '';
                        const compraOSNum = compra['OS DA VENDA'] || compra['OS'] || compra['VENDA_OS'] || compra['numeroOS'] || compra['osNumber'] || compra['Nº DA OS'] || '';
                        const hasOS = Boolean(compraOSNum && String(compraOSNum).trim() && String(compraOSNum).trim() !== '—' && String(compraOSNum).trim() !== '-');

                        return (
                          <div key={index} className="p-4 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-all">
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] font-black uppercase tracking-widest text-sky-400 bg-sky-500/10 px-2 py-0.5 rounded-md">{formatDt}</span>
                                {statusOS && (
                                  <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                    statusOS === 'Aguardando Confirmação'
                                      ? 'bg-sky-500/15 text-sky-300 border-sky-500/40 shadow-sm'
                                      : statusOS === 'Entregue' || statusOS === 'Concluído' || statusOS === 'Pago'
                                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                      : statusOS === 'Aguardando Lente'
                                      ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                                      : statusOS === 'Pronto para Retirada'
                                      ? 'bg-yellow-500/10 text-yellow-400 border-yellow-500/30'
                                      : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                                  }`}>
                                    {statusOS === 'Aguardando Confirmação' ? '🔵 Aguardando Confirmação' : statusOS}
                                  </span>
                                )}
                                {(compra.isSecondaryOS || compra.FINANCEIRO_UNIFICADO || compra.financeiroUnificado) && (
                                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-full">
                                    OS Adicional
                                  </span>
                                )}
                                {(compra['PACIENTE'] || compra['NOME_BENEFICIARIO'] || compra['CLIENTE_BENEFICIARIO'] || compra.nomePessoa) && (
                                  <span className="text-[10px] font-bold text-pink-300 bg-pink-500/15 border border-pink-500/30 px-2 py-0.5 rounded-full flex items-center gap-1 shadow-sm">
                                    <User size={10} className="text-pink-400" />
                                    <span>Paciente: {compra['PACIENTE'] || compra['NOME_BENEFICIARIO'] || compra['CLIENTE_BENEFICIARIO'] || compra.nomePessoa}</span>
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-slate-400">OS: {compraOSNum || '—'}</span>
                                {onDeleteSale && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSaleDeleteModalData({ index, compra, osNum: compra['OS DA VENDA'] || compra['OS'] || '—' });
                                      setSaleDeleteDebtChoice(true);
                                    }}
                                    className="w-5 h-5 flex items-center justify-center rounded-full bg-white/0 hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 transition-all cursor-pointer"
                                    title="Excluir OS / Venda com opção para dívidas"
                                  >
                                    <X size={13} />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="space-y-1.5 mb-3">
                              <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">Descrição:</p>
                              <p className="text-sm font-bold text-slate-100 bg-black/30 p-2.5 rounded-xl border border-white/5">
                                {compra['PRODUTO'] || [compra['ARMAÇÃO'], compra['LENTE']].filter(Boolean).join(' + ') || compra['LENTE'] || compra['ARMAÇÃO'] || compra['DESCRICAO'] || 'Óculos Completo'}
                              </p>
                              {(compra['ARMAÇÃO'] || compra['LENTE'] || compra['COR'] || compra['MATERIAL'] || compra['TRATAMENTO'] || compra['DETALHES']) && (
                                <div className="flex flex-wrap gap-1.5 text-[10px]">
                                  {compra['ARMAÇÃO'] && (
                                    <span className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/25 text-amber-300 font-bold">
                                      Armação: {compra['ARMAÇÃO']}
                                    </span>
                                  )}
                                  {compra['LENTE'] && (
                                    <span className="px-2 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/25 text-indigo-300 font-bold">
                                      Lente: {compra['LENTE']}
                                    </span>
                                  )}
                                  {(compra['COR'] || compra['MATERIAL'] || compra['TRATAMENTO']) && (
                                    <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-slate-300 font-semibold">
                                      {[compra['COR'], compra['MATERIAL'], compra['TRATAMENTO']].filter(Boolean).join(' • ')}
                                    </span>
                                  )}
                                  {compra['DETALHES'] && (
                                    <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-slate-300">
                                      {compra['DETALHES']}
                                    </span>
                                  )}
                                </div>
                              )}
                              {(compra['OD_ESF'] || compra['OE_ESF'] || compra['OD_CIL'] || compra['OE_CIL'] || compra['ADICAO']) && (
                                <p className="text-[10.5px] font-mono text-cyan-300/90 bg-cyan-950/30 border border-cyan-500/20 px-2.5 py-1 rounded-lg">
                                  <strong>Grau:</strong> OD {compra['OD_ESF'] || '0.00'}/{compra['OD_CIL'] || '0.00'} ({compra['OD_EIXO'] || '0'}°) · OE {compra['OE_ESF'] || '0.00'}/{compra['OE_CIL'] || '0.00'} ({compra['OE_EIXO'] || '0'}°){compra['ADICAO'] ? ` · Ad: +${compra['ADICAO']}` : ''}
                                </p>
                              )}
                              {(() => {
                                const cFin = resolveOSFinancials(compra, currentClient);
                                return (cFin.isCortesia || cFin.desconto > 0 || cFin.descontoVoucher > 0 || compra['VOUCHER'] || compra['RECEITA_FOTO']) ? (
                                  <div className="flex flex-wrap gap-1.5 text-[10px]">
                                    {cFin.isCortesia && (
                                      <span className="px-2 py-0.5 rounded-full bg-pink-500/20 border border-pink-500/40 text-pink-200 font-black">
                                        🎁 Cortesia (100% Desconto)
                                      </span>
                                    )}
                                    {!cFin.isCortesia && cFin.desconto > 0 && (
                                      <span className="px-2 py-0.5 rounded-full bg-pink-500/15 border border-pink-500/35 text-pink-300 font-black">
                                        🏷️ Desconto: -R$ {formatMoney(cFin.desconto)}{cFin.descontoPercentual > 0 ? ` (${cFin.descontoPercentual}%)` : ''}
                                      </span>
                                    )}
                                    {(compra['VOUCHER'] || cFin.descontoVoucher > 0) && (
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-black">
                                        🎟️ Voucher{compra['VOUCHER'] ? `: ${compra['VOUCHER']}` : ''}{cFin.descontoVoucher > 0 ? ` (-R$ ${formatMoney(cFin.descontoVoucher)})` : ''}
                                      </span>
                                    )}
                                    {(compra['RECEITA_FOTO'] || compra['FOTO_RECEITA'] || compra['Foto da Receita']) && (
                                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 font-black">
                                        📄 Receita Anexada
                                      </span>
                                    )}
                                  </div>
                                ) : null;
                              })()}
                              {(compra['FORMAS_PAGAMENTO'] || compra['FORMA_PAGTO']) && (
                                <p className="text-[10.5px] text-slate-300">
                                  <span className="font-semibold text-slate-500">Pagamento:</span> {compra['FORMAS_PAGAMENTO'] || compra['FORMA_PAGTO']}
                                </p>
                              )}
                              {compra['OBSERVACOES'] && (
                                <p className="text-xs text-slate-400 italic">
                                  <span className="font-semibold text-slate-500">Obs:</span> {compra['OBSERVACOES']}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center justify-between pt-2 border-t border-white/5 flex-wrap gap-2">
                              <span className="text-sm font-black text-emerald-400">R$ {formatMoney(compra['VALOR TOTAL'] || compra['VALOR DO ORÇAMENTO'] || compra['VALOR DA VENDA'] || compra['VALOR'])}</span>
                              
                              <div className="flex items-center gap-2">
                                {/* Botão Editar OS */}
                                {hasOS && (
                                  <button
                                    type="button"
                                    onClick={() => setEditingOS(compra)}
                                    className="flex items-center gap-1.5 text-xs text-pink-400 hover:text-pink-300 font-bold px-2.5 py-1 rounded-lg bg-pink-500/10 hover:bg-pink-500/20 border border-pink-500/20 transition-all active:scale-95"
                                    title="Editar Dados da OS (Graus, Armação, Lente, Status, Prazos, Valores)"
                                  >
                                    <Pencil size={13} />
                                    <span>Editar OS</span>
                                  </button>
                                )}

                                {hasOS && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const mapCompraToPrintOS = (row, idx = 0, totalCount = 1) => {
                                        const resolvedRowFin = resolveOSFinancials(row, currentClient);
                                        const rowFormas = row['FORMAS_PAGAMENTO'] || row['FORMA_PAGTO'] || row['MEIO_PAGAMENTO'] || row['FORMA DE PAGAMENTO'] || '';
                                        let rowParcelas = [];
                                        if (Array.isArray(row.parcelas)) {
                                          rowParcelas = row.parcelas;
                                        } else if (row['PARCELAS_JSON']) {
                                          try {
                                            rowParcelas = typeof row['PARCELAS_JSON'] === 'string' ? JSON.parse(row['PARCELAS_JSON']) : row['PARCELAS_JSON'];
                                          } catch (_) { rowParcelas = []; }
                                        }
                                        let rowItens = [];
                                        try {
                                          if (Array.isArray(row.itens)) rowItens = row.itens;
                                          else if (row.ITENS_JSON) rowItens = typeof row.ITENS_JSON === 'string' ? JSON.parse(row.ITENS_JSON) : row.ITENS_JSON;
                                        } catch (_) { rowItens = []; }
                                        const rowResp = resolveDistinctResponsible(row, currentClient);
                                        const rowOSNum = row['OS DA VENDA'] || row['OS'] || row['VENDA_OS'] || '';
                                        const isPrimaryRow = idx === 0 && (totalCount === 1 || Number(row.osIndex) === 1 || /-\s*1$/.test(String(rowOSNum)));
                                        const rowIsSecondary = !isPrimaryRow && Boolean(
                                          row.isSecondaryOS ||
                                          (totalCount > 1 && idx > 0) ||
                                          (!resolvedRowFin.isCortesia && (row.FINANCEIRO_UNIFICADO || row.financeiroUnificado) && String(resolvedRowFin.totalFmt || '').trim() === '0,00')
                                        );
                                        const rowUnit = resolveOSUnit(row, currentClient);
                                        return {
                                          ...row,
                                          raw: row,
                                          numeroOS: rowOSNum,
                                          selectedCity: rowUnit,
                                          unidade: rowUnit,
                                          medico: row['MEDICO'] || '',
                                          lente: row['LENTE'] || '',
                                          armacao: row['ARMAÇÃO'] || '',
                                          valorTotal: rowIsSecondary ? '0,00' : resolvedRowFin.totalFmt,
                                          valorEntrada: rowIsSecondary ? '0,00' : resolvedRowFin.entradaFmt,
                                          restante: rowIsSecondary ? '0,00' : resolvedRowFin.restanteFmt,
                                          'VALOR TOTAL': rowIsSecondary ? '0,00' : resolvedRowFin.totalFmt,
                                          'VALOR ENTRADA': rowIsSecondary ? '0,00' : resolvedRowFin.entradaFmt,
                                          'RESTANTE': rowIsSecondary ? '0,00' : resolvedRowFin.restanteFmt,
                                          dataVenda: row['DATA  DA VENDA'] || row['DATA DA VENDA'] || row['DATA_VENDA'] || row['Data da Venda'] || row['data_venda'] || row['DATA'] || row['Data'] || '',
                                          dataEntrega: row['DATA ENTREGA ÓCULOS'] || row['DATA_ENTREGA'] || row['PREVISAO_ENTREGA'] || '',
                                          formasPagamento: rowIsSecondary ? 'Cobrança Unificada' : rowFormas,
                                          FORMA_ENTRADA: rowIsSecondary ? '' : (row['FORMA_ENTRADA'] || row['formaPagamentoEntrada'] || ''),
                                          formaPagamentoEntrada: rowIsSecondary ? '' : (row['formaPagamentoEntrada'] || row['FORMA_ENTRADA'] || ''),
                                          FORMA_RESTANTE: rowIsSecondary ? '' : (row['FORMA_RESTANTE'] || row['formaPagamentoRestante'] || ''),
                                          formaPagamentoRestante: rowIsSecondary ? '' : (row['formaPagamentoRestante'] || row['FORMA_RESTANTE'] || ''),
                                          parcelas: rowIsSecondary ? [] : rowParcelas,
                                          PARCELAS_JSON: rowIsSecondary ? '[]' : (row['PARCELAS_JSON'] || JSON.stringify(rowParcelas)),
                                          isSecondaryOS: rowIsSecondary,
                                          financeiroUnificado: Boolean(row.FINANCEIRO_UNIFICADO || row.financeiroUnificado || totalCount > 1),
                                          osIndex: row.osIndex || (idx + 1),
                                          totalOS: totalCount,
                                          isMultiOS: totalCount > 1,
                                          nomePessoa: row['PACIENTE'] || row['NOME_BENEFICIARIO'] || row.nomePessoa || '',
                                          PACIENTE: row['PACIENTE'] || row['NOME_BENEFICIARIO'] || row.nomePessoa || '',
                                          responsavelNome: rowResp.respName,
                                          responsavelCpf: rowResp.respCpf,
                                          'Responsável Nome': rowResp.respName,
                                          'Responsável CPF': rowResp.respCpf,
                                          cor: row['COR'] || row['Cor'] || '',
                                          material: row['MATERIAL'] || row['Material'] || '',
                                          tratamento: row['TRATAMENTO'] || row['Tratamento'] || '',
                                          referenciaSku: row['REFERENCIA_SKU'] || row['referenciaSku'] || row['CODIGO'] || '',
                                          detalhes: row['DETALHES'] || row['detalhes'] || '',
                                          ponteAro: row['PONTE_ARO'] || row['ponteAro'] || '',
                                          diagonalMaior: row['DIAGONAL_MAIOR'] || row['diagonalMaior'] || '',
                                          alturaVertical: row['ALTURA_VERTICAL'] || row['alturaVertical'] || '',
                                          ponte: row['PONTE'] || row['ponte'] || '',
                                          aro: row['ARO'] || row['aro'] || '',
                                          itens: rowItens,
                                          ITENS_JSON: row.ITENS_JSON || JSON.stringify(rowItens),
                                          observacoes: row['OBSERVACOES'] || row['OBS'] || row['Observações'] || row.observacoes || '',
                                          odEsf: row['OD_ESF'] || row['odEsf'] || '',
                                          odCil: row['OD_CIL'] || row['odCil'] || '',
                                          odEixo: row['OD_EIXO'] || row['odEixo'] || '',
                                          odDnp: row['OD_DNP'] || row['odDnp'] || '',
                                          odAlt: row['OD_ALT'] || row['odAlt'] || '',
                                          odDp: row['OD_DP'] || row['odDp'] || '',
                                          odOpa: row['OD_OPA'] || row['odOpa'] || '',
                                          oeEsf: row['OE_ESF'] || row['oeEsf'] || '',
                                          oeCil: row['OE_CIL'] || row['oeCil'] || '',
                                          oeEixo: row['OE_EIXO'] || row['oeEixo'] || '',
                                          oeDnp: row['OE_DNP'] || row['oeDnp'] || '',
                                          oeAlt: row['OE_ALT'] || row['oeAlt'] || '',
                                          oeDp: row['OE_DP'] || row['oeDp'] || '',
                                          oeOpa: row['OE_OPA'] || row['oeOpa'] || '',
                                          odPertoEsf: row['OD_PERTO_ESF'] || row['odPertoEsf'] || '',
                                          odPertoCil: row['OD_PERTO_CIL'] || row['odPertoCil'] || '',
                                          odPertoEixo: row['OD_PERTO_EIXO'] || row['odPertoEixo'] || '',
                                          odPertoDnp: row['OD_PERTO_DNP'] || row['odPertoDnp'] || '',
                                          odPertoAlt: row['OD_PERTO_ALT'] || row['odPertoAlt'] || '',
                                          odPertoDp: row['OD_PERTO_DP'] || row['odPertoDp'] || '',
                                          odPertoOpa: row['OD_PERTO_OPA'] || row['odPertoOpa'] || '',
                                          oePertoEsf: row['OE_PERTO_ESF'] || row['oePertoEsf'] || '',
                                          oePertoCil: row['OE_PERTO_CIL'] || row['oePertoCil'] || '',
                                          oePertoEixo: row['OE_PERTO_EIXO'] || row['oePertoEixo'] || '',
                                          oePertoDnp: row['OE_PERTO_DNP'] || row['oePertoDnp'] || '',
                                          oePertoAlt: row['OE_PERTO_ALT'] || row['oePertoAlt'] || '',
                                          oePertoDp: row['OE_PERTO_DP'] || row['oePertoDp'] || '',
                                          oePertoOpa: row['OE_PERTO_OPA'] || row['oePertoOpa'] || '',
                                          adicao: row['ADICAO'] || row['adicao'] || '',
                                          laboratorio: row['LABORATORIO'] || row['Laboratório'] || row['LAB'] || '',
                                          voucher: rowIsSecondary ? '' : (row['VOUCHER'] || row['voucher'] || ''),
                                          descontoVoucher: rowIsSecondary ? 0 : (resolvedRowFin.descontoVoucher || row['DESCONTO_VOUCHER'] || 0),
                                          subtotal: rowIsSecondary ? 0 : (resolvedRowFin.subtotal || row['SUBTOTAL'] || row.subtotal || 0),
                                          desconto: rowIsSecondary ? 0 : (resolvedRowFin.desconto || row['DESCONTO'] || row.desconto || 0),
                                          descontoPercentual: rowIsSecondary ? 0 : (resolvedRowFin.descontoPercentual || row['DESCONTO_PERCENTUAL'] || row.descontoPercentual || 0),
                                          TIPO_DESCONTO: rowIsSecondary ? '' : (row['TIPO_DESCONTO'] || row['tipo_desconto'] || ''),
                                          isCortesia: rowIsSecondary ? false : Boolean(resolvedRowFin.isCortesia || row.isCortesia || row.CORTESIA),
                                          CORTESIA: rowIsSecondary ? false : Boolean(resolvedRowFin.isCortesia || row.isCortesia || row.CORTESIA),
                                          RECEITA_FOTO: row['RECEITA_FOTO'] || row['FOTO_RECEITA'] || row['Foto da Receita'] || ''
                                        };
                                      };

                                      const compraSaleKey = String(compra.parentSaleId || compra.saleId || '').trim();
                                      const linkedList = (compra.allLinkedOS && Array.isArray(compra.allLinkedOS) && compra.allLinkedOS.length > 1) || compraSaleKey
                                        ? localHistory.filter(h => {
                                            const hSaleKey = String(h.parentSaleId || h.saleId || h.id || '').trim();
                                            const hOS = String(h['OS DA VENDA'] || h['OS'] || h['VENDA_OS'] || '').trim();
                                            if (compraSaleKey && hSaleKey && hSaleKey === compraSaleKey) return true;
                                            if (Array.isArray(compra.allLinkedOS) && hOS && compra.allLinkedOS.includes(hOS)) return true;
                                            return false;
                                          }).sort((a, b) => (Number(a.osIndex) || 99) - (Number(b.osIndex) || 99))
                                        : [];

                                      if (linkedList.length > 1) {
                                        const mappedMulti = linkedList.map((r, rIdx) => mapCompraToPrintOS(r, rIdx, linkedList.length));
                                        setOsDataForPrint({
                                          ...mappedMulti[0],
                                          isMultiOS: true,
                                          multiOrders: mappedMulti
                                        });
                                      } else {
                                        setOsDataForPrint(mapCompraToPrintOS(compra, 0, 1));
                                      }
                                      setIsPrintingProfile(false);
                                      setTimeout(() => {
                                        window.print();
                                        setTimeout(() => setOsDataForPrint(null), 1500);
                                      }, 300);
                                    }}
                                    className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 font-bold px-2 py-1 rounded bg-indigo-500/10 hover:bg-indigo-500/20 transition-all"
                                  >
                                    <Printer size={13} /> Imprimir OS
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handlePrintPurchaseReceipt(compra)}
                                  className="flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 font-bold px-2 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 transition-all cursor-pointer shadow-xs"
                                  title="Imprimir Recibo Oficial A4 de Pagamento desta Venda"
                                >
                                  <FileText size={13} /> Recibo de Pagamento
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-center py-6 border border-dashed border-white/10 rounded-2xl mb-6">
                      <p className="text-xs text-slate-500">Nenhuma compra registrada para este cliente.</p>
                    </div>
                  )}

                  {/* Boletos do Cliente (Contas a Receber) */}
                  {clientErpInvoices && clientErpInvoices.length > 0 && (
                    <div className="mb-6">
                      <div className="flex items-center justify-between mb-4">
                        <h3 className="text-lg font-black flex items-center gap-2 text-emerald-400">
                          <DollarSign size={18} /> Mensalidades e Boletos (Financeiro)
                        </h3>
                        <span className="text-xs text-slate-400 font-medium">
                          {clientErpInvoices.length} {clientErpInvoices.length === 1 ? 'duplicata vinculada' : 'duplicatas vinculadas'}
                        </span>
                      </div>
                      <div className="bg-slate-900 border border-white/5 rounded-2xl overflow-hidden">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-950 text-slate-400 border-b border-white/5 uppercase tracking-wider text-[10px]">
                            <tr>
                              <th className="p-3 font-black">Descrição / Venda OS</th>
                              <th className="p-3 font-black">Vencimento</th>
                              <th className="p-3 font-black">Valor</th>
                              <th className="p-3 font-black text-center">Situação</th>
                              <th className="p-3 font-black text-center">Comprovante</th>
                              <th className="p-3 font-black text-center">Ações</th>
                            </tr>
                          </thead>
                          <tbody>
                            {clientErpInvoices.sort((a,b) => {
                              const dA = new Date(a.DATA_VENCIMENTO || a['DATA VENCIMENTO'] || a.VENCIMENTO || 0);
                              const dB = new Date(b.DATA_VENCIMENTO || b['DATA VENCIMENTO'] || b.VENCIMENTO || 0);
                              return dA - dB;
                            }).map((inv, idx) => {
                              const dtVenc = inv.DATA_VENCIMENTO || inv['DATA VENCIMENTO'] || inv.VENCIMENTO;
                              let formatVenc = dtVenc;
                              if (dtVenc) {
                                const [y,m,d] = String(dtVenc).split('-');
                                if (y && m && d) formatVenc = `${d}/${m}/${y}`;
                              }
                              const status = inv.STATUS || inv.status || 'Pendente';
                              const isPaid = status === 'Recebido' || status === 'Pago';
                              const statusColor = isPaid 
                                ? 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20' 
                                : status.includes('Atrasado') || status.includes('Inadimplente') 
                                ? 'text-rose-400 bg-rose-400/10 border-rose-400/20' 
                                : 'text-amber-400 bg-amber-400/10 border-amber-400/20';
                              const hasReceipt = Boolean(
                                inv.COMPROVANTE || inv.comprovante || inv.ANEXO_COMPROVANTE ||
                                inv.RECIBO || inv.recibo || inv.Recibo ||
                                inv.RECIBO_PAGAMENTO || inv.recibo_pagamento ||
                                inv.COMPROVANTE_PAGAMENTO || inv.comprovante_pagamento
                              );

                              return (
                                <tr key={idx} className="border-b border-white/5 last:border-0 hover:bg-white/5 transition-colors">
                                  <td className="p-3 font-bold text-slate-300">
                                    <div className="flex flex-col gap-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span>{inv.DESCRICAO || inv.descricao || `Venda OS #${inv.VENDA_OS || inv.OS}`}</span>
                                        {(inv.VENDA_OS || inv.OS) && (
                                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-sky-500/10 text-sky-400 font-mono font-bold border border-sky-500/20">
                                            #{String(inv.VENDA_OS || inv.OS).replace(/^#/, '')}
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-1 text-[9px] flex-wrap">
                                        {Boolean(inv.BOLETO_PAGADOR_NOME || inv.TITULAR_PARCELA || inv.RESPONSAVEL_NOME || inv['Responsável Nome']) && (
                                          <span className="inline-flex items-center gap-0.5 text-amber-300 font-semibold bg-amber-500/10 px-1.5 py-0.2 rounded border border-amber-500/20">
                                            🛡️ Pagador/Resp: {inv.BOLETO_PAGADOR_NOME || inv.TITULAR_PARCELA || inv.RESPONSAVEL_NOME || inv['Responsável Nome']}
                                          </span>
                                        )}
                                        {Boolean(inv.PACIENTE && inv.PACIENTE !== inv.CLIENTE) && (
                                          <span className="inline-flex items-center gap-0.5 text-fuchsia-300 font-semibold bg-fuchsia-500/10 px-1.5 py-0.2 rounded border border-fuchsia-500/20">
                                            👤 Paciente: {inv.PACIENTE}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="p-3 font-medium text-slate-400">
                                    {formatVenc}
                                  </td>
                                  <td className="p-3 font-black text-slate-200">
                                    R$ {formatMoney(parseCurrency(inv.VALOR))}
                                  </td>
                                  <td className="p-3 text-center">
                                    <span className={`px-2 py-0.5 rounded border text-[10px] font-black uppercase tracking-wider inline-block ${statusColor}`}>
                                      {status}
                                    </span>
                                  </td>
                                  <td className="p-3 text-center">
                                    {hasReceipt ? (
                                      <button
                                        type="button"
                                        onClick={() => setReceiptModalInvoice(inv)}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 border border-emerald-500/30 transition-all shadow-sm"
                                        title="Ver Comprovante Anexado"
                                      >
                                        <Paperclip size={12} />
                                        <span>Comprovante</span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setReceiptModalInvoice(inv)}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 border border-white/10 transition-all"
                                        title="Anexar Comprovante de Pagamento"
                                      >
                                        <Upload size={11} />
                                        <span>Anexar</span>
                                      </button>
                                    )}
                                  </td>
                                  <td className="p-3 text-center">
                                    {isPaid ? (
                                      <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                        <span className="text-[10px] font-bold text-emerald-400 flex items-center gap-1">
                                          <CheckCircle size={11} /> Quitado
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handlePrintSingleReceipt(inv)}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-wider bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 border border-sky-500/30 transition-all shadow-sm cursor-pointer"
                                          title="Imprimir Recibo Oficial A4 de Quitação desta Parcela"
                                        >
                                          <Printer size={10} />
                                          <span>Recibo A4</span>
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleSettleSingleInvoice(inv)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 border border-emerald-500/30 transition-all shadow-sm"
                                        title="Quitar esta parcela e lançar no Fluxo de Caixa"
                                      >
                                        <CheckCircle size={11} />
                                        <span>Quitar</span>
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Recibos de Pagamento Registrados no Caixa (FLUXO_CAIXA) */}
                  {clientCashReceipts && clientCashReceipts.length > 0 && (
                    <div className="mb-6">
                      <div className="flex items-center justify-between mb-4">
                        <h3 className="text-lg font-black flex items-center gap-2 text-sky-400">
                          <CheckCircle2 size={18} /> Recibos de Pagamentos em Caixa (Fluxo de Caixa)
                        </h3>
                        <span className="text-xs text-slate-400 font-medium">
                          {clientCashReceipts.length} {clientCashReceipts.length === 1 ? 'recibo' : 'recibos'}
                        </span>
                      </div>
                      <div className="bg-slate-900 border border-white/5 rounded-2xl overflow-hidden">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-950 text-slate-400 border-b border-white/5 uppercase tracking-wider text-[10px]">
                            <tr>
                              <th className="p-3 font-black">Histórico / Movimento</th>
                              <th className="p-3 font-black">Data / Hora</th>
                              <th className="p-3 font-black">Forma de Pagto</th>
                              <th className="p-3 font-black">Valor</th>
                              <th className="p-3 font-black text-center">Situação</th>
                              <th className="p-3 font-black text-center">Ações</th>
                            </tr>
                          </thead>
                          <tbody>
                            {clientCashReceipts.map((mov, mIdx) => {
                              const movVal = parseCurrency(mov.valor || mov.VALOR || 0);
                              const movDate = mov.data || mov.DATA || (mov.dataHora ? new Date(mov.dataHora).toLocaleDateString('pt-BR') : '—');
                              const movForma = mov.formaPagamento || mov.FORMA_PAGAMENTO || mov.meioPagamento || 'Dinheiro';
                              return (
                                <tr key={mIdx} className="border-b border-white/5 last:border-0 hover:bg-white/5 transition-colors">
                                  <td className="p-3 font-bold text-slate-300">
                                    {mov.motivo || mov.detalhes || (mov.osNumero ? `Recebimento OS #${mov.osNumero}` : 'Pagamento de Venda/Débito')}
                                  </td>
                                  <td className="p-3 font-medium text-slate-400">
                                    {movDate} {mov.hora || mov.HORA ? `às ${mov.hora || mov.HORA}` : ''}
                                  </td>
                                  <td className="p-3 font-medium text-slate-300">
                                    {movForma}
                                  </td>
                                  <td className="p-3 font-black text-emerald-400">
                                    R$ {formatMoney(movVal)}
                                  </td>
                                  <td className="p-3 text-center">
                                    <span className="px-2 py-0.5 rounded border text-[10px] font-black uppercase tracking-wider inline-block text-emerald-400 bg-emerald-400/10 border-emerald-400/20">
                                      Recebido
                                    </span>
                                  </td>
                                  <td className="p-3 text-center">
                                    <button
                                      type="button"
                                      onClick={() => handlePrintCashReceipt(mov)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 border border-sky-500/30 transition-all shadow-sm cursor-pointer"
                                      title="Imprimir Recibo Oficial A4 deste Pagamento"
                                    >
                                      <Printer size={10} />
                                      <span>Recibo A4</span>
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Form de Registro de Pagamento */}
                  <AnimatePresence>
                    {isRegisteringPayment && (
                      <motion.form
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        onSubmit={handlePaymentFormSubmit}
                        className="mb-6 p-5 rounded-2xl bg-emerald-950/20 border border-emerald-500/30 space-y-4 shadow-xl"
                      >
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-black uppercase tracking-widest text-emerald-400 flex items-center gap-2">
                            <DollarSign size={15} /> Registrar Pagamento do Cliente
                          </h4>
                          {parseCurrency(currentClient['Valor Devido']) > 0 && (
                            <button
                              type="button"
                              onClick={() => setPaymentAmount(formatMoney(currentClient['Valor Devido']))}
                              className="text-[11px] font-bold text-emerald-300 bg-emerald-500/20 hover:bg-emerald-500/30 px-2.5 py-1 rounded-lg border border-emerald-500/30 transition-all"
                            >
                              Preencher Saldo Devedor (R$ {formatMoney(currentClient['Valor Devido'])})
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                          {/* 1. Valor do Pagamento */}
                          <div className="space-y-1">
                            <label className="text-[10px] uppercase text-emerald-400 font-bold ml-1 flex items-center gap-1">
                              <DollarSign size={12} /> Valor do Pagamento (R$)
                            </label>
                            <input 
                              type="text" 
                              inputMode="decimal"
                              required 
                              placeholder="0,00" 
                              value={paymentAmount} 
                              onChange={e => setPaymentAmount(e.target.value)} 
                              onBlur={e => {
                                const num = parseCurrency(e.target.value);
                                if (num > 0) setPaymentAmount(formatMoney(num));
                              }}
                              className="w-full bg-black/40 border border-emerald-500/30 rounded-xl px-3.5 py-2 text-sm text-white font-bold focus:outline-none focus:border-emerald-500/60" 
                            />
                          </div>

                          {/* 2. Data de Pagamento */}
                          <div className="space-y-1">
                            <label className="text-[10px] uppercase text-emerald-400 font-bold ml-1 flex items-center gap-1">
                              <Calendar size={12} /> Data de Pagamento
                            </label>
                            <input 
                              type="date" 
                              required 
                              value={paymentDate} 
                              onChange={e => setPaymentDate(e.target.value)} 
                              className="w-full bg-black/40 border border-emerald-500/30 rounded-xl px-3.5 py-2 text-sm text-white font-bold focus:outline-none focus:border-emerald-500/60 [color-scheme:dark]" 
                            />
                          </div>

                          {/* 3. Forma de Pagamento */}
                          <div className="space-y-1">
                            <label className="text-[10px] uppercase text-emerald-400 font-bold ml-1 flex items-center gap-1">
                              <CreditCard size={12} /> Forma de Pagamento
                            </label>
                            <select 
                              value={paymentMethod} 
                              onChange={e => setPaymentMethod(e.target.value)} 
                              className="w-full bg-slate-900 border border-emerald-500/30 rounded-xl px-3.5 py-2 text-sm text-white font-bold focus:outline-none focus:border-emerald-500/60"
                            >
                              <option value="Dinheiro" className="bg-slate-900 text-white">Dinheiro</option>
                              <option value="PIX" className="bg-slate-900 text-white">PIX</option>
                              <option value="Cartão de Débito" className="bg-slate-900 text-white">Cartão de Débito</option>
                              <option value="Cartão de Crédito" className="bg-slate-900 text-white">Cartão de Crédito</option>
                              <option value="Boleto" className="bg-slate-900 text-white">Boleto</option>
                              <option value="Transferência Bancária" className="bg-slate-900 text-white">Transferência Bancária</option>
                              <option value="Outro" className="bg-slate-900 text-white">Outro</option>
                            </select>
                          </div>

                          {/* 4. OS Selecionada */}
                          <div className="space-y-1">
                            <label className="text-[10px] uppercase text-emerald-400 font-bold ml-1 flex items-center gap-1">
                              <ClipboardList size={12} /> OS Selecionada
                            </label>
                            <input 
                              type="text" 
                              placeholder="Nenhuma ou digite o Nº da OS" 
                              value={paymentOS} 
                              onChange={e => setPaymentOS(e.target.value)} 
                              className="w-full bg-black/40 border border-emerald-500/30 rounded-xl px-3.5 py-2 text-sm text-white font-bold focus:outline-none focus:border-emerald-500/60" 
                            />
                          </div>
                        </div>

                        {/* Botões de Seleção das OSs Existentes do Cliente */}
                        <div className="space-y-2 pt-1">
                          <label className="text-[10px] uppercase text-slate-400 font-bold flex items-center justify-between">
                            <span>Clique no botão para selecionar a OS referente:</span>
                            {paymentOS ? (
                              <span className="text-emerald-400 font-black">Vinculado à OS: {paymentOS}</span>
                            ) : (
                              <span className="text-slate-500">Sem OS vinculada (Avulso)</span>
                            )}
                          </label>

                          <div className="flex flex-wrap gap-2">
                            {clientOSList.length > 0 ? (
                              clientOSList.map(osNum => (
                                <button
                                  key={osNum}
                                  type="button"
                                  onClick={() => setPaymentOS(osNum)}
                                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border ${
                                    paymentOS === osNum
                                      ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-black shadow-lg shadow-emerald-500/25 scale-[1.02]'
                                      : 'bg-black/40 text-slate-300 border-white/10 hover:border-emerald-500/40 hover:text-white'
                                  }`}
                                >
                                  <ClipboardList size={13} /> OS #{osNum}
                                </button>
                              ))
                            ) : (
                              <span className="text-xs text-slate-500 italic py-1">Nenhuma OS anterior encontrada no histórico do cliente.</span>
                            )}
                            <button
                              type="button"
                              onClick={() => setPaymentOS('')}
                              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border ${
                                !paymentOS
                                  ? 'bg-slate-700 text-white border-slate-500 font-black'
                                  : 'bg-black/40 text-slate-400 border-white/10 hover:text-white'
                              }`}
                            >
                              Sem OS / Pagamento Geral
                            </button>
                          </div>
                        </div>

                        {/* Barra de Ações: Checkbox de Recibo e Botões */}
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-3 border-t border-emerald-500/20">
                          <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-300 hover:text-white font-semibold">
                            <input
                              type="checkbox"
                              checked={shouldPrintReceipt}
                              onChange={e => setShouldPrintReceipt(e.target.checked)}
                              className="w-4 h-4 rounded border-emerald-500/40 text-emerald-500 focus:ring-emerald-500/30 bg-black/40 accent-emerald-500"
                            />
                            <span className="flex items-center gap-1.5">
                              <Printer size={13} className="text-emerald-400" />
                              Imprimir Recibo A4 ao Confirmar
                            </span>
                          </label>

                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button 
                              type="button" 
                              onClick={() => setIsRegisteringPayment(false)} 
                              className="px-4 py-2 bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold rounded-xl transition-all"
                            >
                              Cancelar
                            </button>

                            <button 
                              type="button" 
                              onClick={handlePrintFormReceipt} 
                              title="Imprimir Recibo Oficial A4 com os dados preenchidos agora"
                              className="px-4 py-2 bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/30 text-sky-300 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 shadow-sm"
                            >
                              <Printer size={14} /> Imprimir Recibo
                            </button>

                            <button 
                              type="submit" 
                              className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black rounded-xl transition-all shadow-lg shadow-emerald-500/25 flex items-center gap-1.5"
                            >
                              <CheckCircle size={14} /> Confirmar Pagamento {paymentOS ? `(OS: ${paymentOS})` : ''}
                            </button>
                          </div>
                        </div>
                      </motion.form>
                    )}
                  </AnimatePresence>

                  {/* Barra de Ações do Rodapé do Modal */}
                  <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 w-full pt-4 border-t border-white/10">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handlePrintProfile}
                        className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-white/10 hover:bg-white/15 border border-white/20 text-white transition-all shadow-md"
                        title="Imprimir Ficha Cadastral Completa do Cliente e Responsável Legal"
                      >
                        <Printer size={15} /> Imprimir Ficha Cadastral
                      </button>

                      <button
                        onClick={() => {
                          if (onEditClick) {
                            onEditClick(currentClient);
                          } else {
                            handleEnterEditMode();
                          }
                        }}
                        className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/30 text-sky-300 transition-all shadow-md shadow-sky-500/10"
                      >
                        <Edit2 size={15} /> Editar Cadastro
                      </button>
                      
                      {onGenerateOS && (
                        <button
                          onClick={() => onGenerateOS(currentClient)}
                          className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-sky-600 hover:bg-sky-500 text-white transition-all shadow-md shadow-sky-600/20"
                        >
                          <ClipboardList size={15} /> Gerar OS
                        </button>
                      )}

                      <button
                        onClick={() => setIsRegisteringPayment(!isRegisteringPayment)}
                        className={`flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                          isRegisteringPayment 
                            ? 'bg-white/10 text-white' 
                            : 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 border border-emerald-500/30'
                        }`}
                      >
                        <DollarSign size={15} /> Registrar Pagamento
                      </button>

                      {['admin', 'administrativo'].includes(currentUser?.role) && onDeleteClient && (
                        <button
                          type="button"
                          onClick={() => {
                            const nome = currentClient['Nome Completo'] || currentClient['NOME'] || 'este cliente';
                            if (window.confirm(`Tem certeza que deseja excluir o cadastro do cliente "${nome}"? Esta ação removerá o cliente da base de dados e não pode ser desfeita.`)) {
                              onDeleteClient(currentClient);
                              onClose();
                            }
                          }}
                          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white border border-rose-500/20 transition-all"
                          title="Excluir Cliente (Somente Administradores)"
                        >
                          <Trash2 size={15} /> Excluir
                        </button>
                      )}
                    </div>

                    <button onClick={onClose} className="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-slate-400 hover:text-white hover:bg-white/5 transition-all text-center">
                      Fechar
                    </button>
                  </div>
                </>
              )}

            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined' || !isOpen) return null;

  return (
    <>
      {createPortal(modalContent, document.body)}
      {osDataForPrint && currentClient && (
        <PrintableOS clientData={currentClient} osData={osDataForPrint} />
      )}
      {(isPrintingProfile || (!osDataForPrint && isOpen && !printReparcelamentoReceiptData)) && currentClient && (
        <PrintableClientProfile clientData={currentClient} storeName="YASMIN ÓTICA" />
      )}
      {printReparcelamentoReceiptData && (
        <PrintableReparcelamentoReceipt receiptData={printReparcelamentoReceiptData} />
      )}
      {/* Modal de Edição de OS */}
      <EditOSModal
        isOpen={!!editingOS}
        onClose={() => setEditingOS(null)}
        osData={editingOS}
        clientData={currentClient}
        currentUser={currentUser}
        salesData={data?.['Registro_Vendas'] || data?.['BD MARKETING'] || clientHistory || []}
        onSave={handleSaveOS}
      />
      {/* Toast de Sucesso da OS */}
      <AnimatePresence>
        {osSuccessMessage && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-6 left-1/2 -translate-x-1/2 z-[99999] bg-gradient-to-r from-sky-500 via-teal-500 to-emerald-500 text-slate-950 font-black px-6 py-3 rounded-2xl shadow-2xl flex items-center gap-2 text-xs uppercase tracking-wider"
          >
            <CheckCircle2 size={18} />
            <span>OS atualizada com sucesso! Enviada para Aguardando Confirmação do Financeiro.</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal de Anexo e Visualização de Comprovante de Pagamento da Mensalidade */}
      <ReceiptModal
        isOpen={Boolean(receiptModalInvoice)}
        onClose={() => setReceiptModalInvoice(null)}
        row={receiptModalInvoice}
        onSave={async ({ comprovante, nomeArquivo, dataAnexo, markAsPaid }) => {
          if (onUpdateRow && receiptModalInvoice) {
            const nowL = new Date();
            const todayIsoL = `${nowL.getFullYear()}-${String(nowL.getMonth() + 1).padStart(2, '0')}-${String(nowL.getDate()).padStart(2, '0')}`;
            const wasAlreadyPaid = ['recebido', 'pago'].includes(String(receiptModalInvoice.STATUS || receiptModalInvoice.status || '').trim().toLowerCase());
            const updated = {
              ...receiptModalInvoice,
              COMPROVANTE: comprovante,
              comprovante: comprovante,
              RECIBO: comprovante,
              recibo: comprovante,
              RECIBO_PAGAMENTO: comprovante,
              DATA_COMPROVANTE: dataAnexo,
              NOME_COMPROVANTE: nomeArquivo,
              ...(markAsPaid ? { STATUS: 'Recebido', status: 'Recebido', DATA_RECEBIMENTO: todayIsoL, DATA_PAGAMENTO: todayIsoL } : {})
            };
            await onUpdateRow('CONTAS_RECEBER', receiptModalInvoice, updated);
            if (markAsPaid && !wasAlreadyPaid) {
              const valInv = parseCurrency(receiptModalInvoice.VALOR || receiptModalInvoice.valor);
              if (onRegisterPayment) {
                onRegisterPayment(valInv, receiptModalInvoice.VENDA_OS || receiptModalInvoice.OS || '', updated, {
                  paymentDate: todayIsoL,
                  paymentMethod: receiptModalInvoice.MEIO_PAGAMENTO || 'PIX',
                  countInCash: true
                });
              } else {
                await syncInstallmentPaymentDate({
                  installmentRow: updated,
                  newPaymentDate: todayIsoL,
                  data,
                  onUpdateRow,
                  onAddRow,
                  currentUser,
                  contarNoCaixa: true,
                  skipInstallmentUpdate: true
                });
                const curDebt = parseCurrency(currentClient?.['Valor Devido']);
                const nextDebt = Math.max(0, curDebt - valInv);
                const updCli = {
                  ...currentClient,
                  'Valor Devido': nextDebt.toFixed(2).replace('.', ','),
                  'Status de Pagamento': nextDebt <= 0 ? 'Em dia' : currentClient?.['Status de Pagamento']
                };
                setCurrentClient(updCli);
                if (onUpdateClient) onUpdateClient({ oldRow: currentClient, newRow: updCli });
                else onUpdateRow('CLIENTES_CADASTRADOS', currentClient, updCli);
              }
            }
            setReceiptModalInvoice(updated);
          }
        }}
        onDelete={async () => {
          if (onUpdateRow && receiptModalInvoice) {
            const updated = {
              ...receiptModalInvoice,
              COMPROVANTE: '',
              comprovante: '',
              ANEXO_COMPROVANTE: '',
              RECIBO: '',
              recibo: '',
              RECIBO_PAGAMENTO: '',
              DATA_COMPROVANTE: '',
              NOME_COMPROVANTE: ''
            };
            await onUpdateRow('CONTAS_RECEBER', receiptModalInvoice, updated);
            setReceiptModalInvoice(updated);
          }
        }}
      />

      {/* ─── MODAL DE QUITAÇÃO DE PARCELA COM OPÇÃO DE CONTABILIZAR NO CAIXA ─── */}
      <AnimatePresence>
        {settleModalInvoice && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              className="bg-slate-900 border border-emerald-500/30 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                    <CheckCircle size={22} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-white">Recebimento de Parcela</h3>
                    <p className="text-xs text-slate-400 font-mono">
                      {settleModalInvoice.VENDA_OS || settleModalInvoice.OS ? `OS #${settleModalInvoice.VENDA_OS || settleModalInvoice.OS}` : 'Conta a Receber'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSettleModalInvoice(null)}
                  className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="bg-slate-950/70 p-3.5 rounded-2xl border border-white/5 space-y-1.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400">Descrição:</span>
                  <span className="text-white font-bold">{settleModalInvoice.DESCRICAO || settleModalInvoice.descricao || 'Parcela'}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400">Valor da Parcela:</span>
                  <span className="text-emerald-400 font-black text-sm">
                    R$ {formatMoney(parseCurrency(settleModalInvoice.VALOR || settleModalInvoice.valor))}
                  </span>
                </div>
                {settleModalInvoice.DATA_VENCIMENTO && (
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-400">Vencimento Original:</span>
                    <span className="text-slate-300 font-mono">{settleModalInvoice.DATA_VENCIMENTO}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-black uppercase tracking-wider text-slate-300">
                    Data Efetiva do Pagamento
                  </label>
                  <input
                    type="date"
                    value={settlePaymentDate}
                    onChange={(e) => setSettlePaymentDate(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-black uppercase tracking-wider text-slate-300">
                    Forma de Recebimento
                  </label>
                  <select
                    value={settlePaymentMethod}
                    onChange={(e) => setSettlePaymentMethod(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-bold focus:outline-none focus:border-emerald-500"
                  >
                    <option value="Dinheiro">💵 Dinheiro</option>
                    <option value="PIX">⚡ PIX</option>
                    <option value="Cartão de Débito">💳 Cartão de Débito</option>
                    <option value="Cartão de Crédito">💳 Cartão de Crédito</option>
                    <option value="Boleto">📄 Boleto / Carnê</option>
                  </select>
                </div>
              </div>

              {/* Opção para Contar no Caixa ou Não */}
              <div className="p-3.5 bg-slate-950/90 border border-slate-800 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-white flex items-center gap-1.5">
                    <DollarSign size={14} className="text-emerald-400" />
                    Contabilizar no Fluxo de Caixa?
                  </span>
                  <button
                    type="button"
                    onClick={() => setSettleCountInCash(prev => !prev)}
                    className={`px-3 py-1 rounded-lg text-xs font-black transition-all ${
                      settleCountInCash
                        ? 'bg-emerald-500 text-white shadow-sm'
                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    }`}
                  >
                    {settleCountInCash ? 'SIM (No Caixa)' : 'NÃO (Apenas Baixa)'}
                  </button>
                </div>
                <p className="text-[10.5px] leading-relaxed text-slate-400">
                  {settleCountInCash
                    ? '✅ O valor entrará como RECEBIMENTO no livro caixa da loja e somará no fechamento diário.'
                    : '⚠️ Apenas baixa administrativa/contábil: o saldo devedor do cliente será abatido, mas o dinheiro NÃO entrará no caixa da loja.'}
                </p>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSettleModalInvoice(null)}
                  className="flex-1 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSettleModal}
                  disabled={isSubmittingSettle}
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-black text-xs shadow-lg shadow-emerald-500/20"
                >
                  {isSubmittingSettle ? 'Processando...' : 'Confirmar Recebimento'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─── MODAL DE EXCLUSÃO DE OS COM OPÇÃO DE APAGAR OU MANTER DÍVIDA ─── */}
      <AnimatePresence>
        {saleDeleteModalData && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              className="bg-slate-900 border border-rose-500/30 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-400">
                    <Trash2 size={22} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-white">Exclusão de Ordem de Serviço</h3>
                    <p className="text-xs text-slate-400 font-mono">
                      OS #{saleDeleteModalData.osNum}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSaleDeleteModalData(null)}
                  className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">
                Você solicitou a exclusão desta Ordem de Serviço. Como deseja tratar as <strong>dívidas / parcelas</strong> vinculadas a ela?
              </p>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setSaleDeleteDebtChoice(true)}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all ${
                    saleDeleteDebtChoice
                      ? 'bg-rose-500/15 border-rose-500/50 shadow-sm'
                      : 'bg-slate-950/50 border-white/5 hover:border-white/10'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${saleDeleteDebtChoice ? 'border-rose-400 bg-rose-500' : 'border-slate-600'}`}>
                      {saleDeleteDebtChoice && <div className="w-1.5 h-1.5 bg-white rounded-full" />}
                    </div>
                    <span className="text-xs font-black text-white">🔴 Apagar a OS e ELIMINAR a dívida (Padrão)</span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1 pl-6">
                    Exclui a OS, apaga as parcelas em Contas a Receber e zera a cobrança desta OS na ficha do cliente.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setSaleDeleteDebtChoice(false)}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all ${
                    !saleDeleteDebtChoice
                      ? 'bg-amber-500/15 border-amber-500/50 shadow-sm'
                      : 'bg-slate-950/50 border-white/5 hover:border-white/10'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${!saleDeleteDebtChoice ? 'border-amber-400 bg-amber-500' : 'border-slate-600'}`}>
                      {!saleDeleteDebtChoice && <div className="w-1.5 h-1.5 bg-slate-950 rounded-full" />}
                    </div>
                    <span className="text-xs font-black text-white">🟡 Apagar a OS e MANTER a dívida ativa</span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1 pl-6">
                    Exclui a OS da produção/laboratório, mas preserva os boletos e o saldo devedor do cliente para cobrança ativa.
                  </p>
                </button>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSaleDeleteModalData(null)}
                  className="flex-1 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSaleDelete}
                  disabled={isDeletingSale}
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-red-600 hover:from-rose-400 hover:to-red-500 text-white font-black text-xs shadow-lg shadow-rose-500/20"
                >
                  {isDeletingSale ? 'Excluindo...' : 'Confirmar Exclusão'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};

export default ClientProfileModal;
