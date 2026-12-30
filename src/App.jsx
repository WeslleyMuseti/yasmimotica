import React, { useState, useEffect, useRef, useMemo } from 'react';
import Login from './components/Login';
import AdminUsers from './components/AdminUsers';
import DataSync from './components/DataSync';
import Dashboard from './components/Dashboard';
import GlobalSearch from './components/GlobalSearch';
import RowDetailsModal from './components/RowDetailsModal';
import RowEditModal from './components/RowEditModal';
import { COLUMN_LABELS, CANONICAL_ALIASES } from './components/DataTable';
import ClientRegistration from './components/ClientRegistration';
import ErpOptica from './components/ErpOptica';
import OSManagement from './components/OSManagement';
import POSRegister from './components/POSRegister';
import LoadingScreen from './components/LoadingScreen';
import HistoricoLegadoView from './components/HistoricoLegadoView';
import { Eye, Upload, Download, RefreshCw, Users, AlertTriangle, Package, UserCog, ClipboardList, LogOut, ShoppingCart, Menu, Wifi, WifiOff, KeyRound, Building, Megaphone, Bell, Database, Sparkles } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import * as XLSX from 'xlsx';
import FirebaseSetupScreen from './components/FirebaseSetupScreen';
import NavigationDrawer from './components/NavigationDrawer';
import ChangePasswordModal from './components/ChangePasswordModal';
import { 
  CentralBroadcastAlert, 
  AdminBroadcastModal, 
  BroadcastHistoryModal 
} from './components/BroadcastChatModal';
import { isConfigured, db } from './firebase';
import { 
  subscribeToCollections,
  isSameClient, 
  saveDocument, 
  deleteDocument, 
  hashPassword, 
  isPasswordHashed,
  getOfflineQueue,
  processOfflineQueue,
  saveOfflineSnapshot,
  loadOfflineSnapshot,
  loadMasterCache,
  saveMasterCache,
  saveCollectionToIndexedDb,
  syncUserPasswordToFirestore,
  OFFLINE_QUEUE_KEY,
  saveBatch,
  areUserListsEqual,
  reconcileUsers,
  sanitizeStephanieMusetiData,
  isStephanieMuseti,
  normalizeLentesAllDigital,
  forceResyncCollections
} from './firebaseSync';
import { 
  isInstallmentActuallyPaid, 
  ensureInstallmentPaidStatus,
  extractOSFromRow,
  normalizeInstallmentDateIso
} from './reparcelamentoUtils';
import {
  areDataListsEqual,
  stripEphemeralClientFields,
  estimateFirestoreDocBytes,
  FIRESTORE_SAFE_DOC_BYTES
} from './clientEditUtils';

const parseSafeCurrency = (val) => {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  let str = String(val).replace(/R\$\s?/g, '').trim();
  if (!str) return 0;
  if (str.includes(',')) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else {
    const dotCount = (str.match(/\./g) || []).length;
    if (dotCount > 1) {
      str = str.replace(/\./g, '');
    }
  }
  const parsed = parseFloat(str);
  return isNaN(parsed) ? 0 : parsed;
};

// 🛡️ Comparador de listas importado de clientEditUtils.js (compara id, _updatedAtMs, updatedAt e fallback estrutural)

// Hash seguro PBKDF2 padrão para primeiro acesso da conta master
const DEFAULT_MASTER_HASH = "pbkdf2:b3bb279090a24beecaa987cfde1224a1:b473c3a43b120e5f624792b560dff6edc6b56d1865a8fb3d9a0433d7ab13804a";

// 🛡️ Error Boundary Resiliente: Evita tela em branco/cinza caso ocorra qualquer exceção em subcomponentes
class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('⚠️ [AppErrorBoundary] Erro capturado na interface:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    } else {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[500px] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-slate-900 border border-amber-500/30 p-6 rounded-3xl shadow-2xl text-center space-y-4 backdrop-blur-xl">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center mx-auto shadow-lg shadow-amber-500/10">
              <AlertTriangle size={24} />
            </div>
            <div>
              <h3 className="text-base font-black uppercase tracking-wider text-white">Recuperação de Interface</h3>
              <p className="text-xs text-slate-300 mt-1">
                {this.state.error?.message || 'Houve uma falha ao renderizar este módulo.'}
              </p>
            </div>
            <div className="pt-2 flex flex-col gap-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-slate-950 font-black text-xs uppercase tracking-wider transition-all shadow-lg shadow-sky-500/20 cursor-pointer"
              >
                Voltar ao Início / Recarregar Módulo
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    if ('serviceWorker' in navigator) {
                      navigator.serviceWorker.getRegistrations().then(regs => regs.forEach(r => r.unregister()));
                    }
                    if ('caches' in window) {
                      window.caches.keys().then(names => names.forEach(n => window.caches.delete(n)));
                    }
                  } catch (e) {}
                  window.location.href = window.location.origin + window.location.pathname + '?v=' + Date.now();
                }}
                className="w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-400 hover:text-white font-bold text-xs transition-all cursor-pointer"
              >
                Limpar Cache do Navegador e Recarregar
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlinePendingCount, setOfflinePendingCount] = useState(() => getOfflineQueue().length);
  const [showSyncSuccessToast, setShowSyncSuccessToast] = useState(false);
  const [quotaSavingNotice, setQuotaSavingNotice] = useState(null);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);

  // 🛡️ Travas de segurança para evitar loops de escrita automática e consumo excessivo
  const processedDuplicateDeletionsRef = useRef(new Set());
  const hasCleanedStephanieCloudRef = useRef(false);

  const [data, setData] = useState(() => {
    let initial = {
      'CLIENTES_CADASTRADOS': [],
      'Registro_Vendas': [],
      'CAD_LENTES': [],
      'CAD_ARMACOES': [],
      'CAD_ACESSORIOS': [],
      'CAD_BRINDES': [],
      'CONTAS_PAGAR': [],
      'CONTAS_RECEBER': [],
      'VOUCHERS': JSON.parse(localStorage.getItem('YASMIN_VOUCHERS') || '[]'),
      'FLUXO_CAIXA': JSON.parse(localStorage.getItem('YASMIN_FLUXO_CAIXA') || '[]'),
      'COMUNICADOS_SISTEMA': []
    };
    try {
      const backup = loadOfflineSnapshot();
      if (backup && typeof backup === 'object') {
        const isArmacaoTruncated = Array.isArray(backup['CAD_ARMACOES']) && backup['CAD_ARMACOES'].length === 100;
        initial = {
          'CLIENTES_CADASTRADOS': backup['CLIENTES_CADASTRADOS'] || [],
          'Registro_Vendas': backup['Registro_Vendas'] || [],
          'CAD_LENTES': isArmacaoTruncated ? [] : normalizeLentesAllDigital(backup['CAD_LENTES'] || []),
          'CAD_ARMACOES': isArmacaoTruncated ? [] : (backup['CAD_ARMACOES'] || []),
          'CAD_ACESSORIOS': isArmacaoTruncated ? [] : (backup['CAD_ACESSORIOS'] || []),
          'CAD_BRINDES': isArmacaoTruncated ? [] : (backup['CAD_BRINDES'] || []),
          'CONTAS_PAGAR': backup['CONTAS_PAGAR'] || [],
          'CONTAS_RECEBER': backup['CONTAS_RECEBER'] || [],
          'VOUCHERS': backup['VOUCHERS'] || JSON.parse(localStorage.getItem('YASMIN_VOUCHERS') || '[]'),
          'FLUXO_CAIXA': backup['FLUXO_CAIXA'] || JSON.parse(localStorage.getItem('YASMIN_FLUXO_CAIXA') || '[]'),
          'COMUNICADOS_SISTEMA': backup['COMUNICADOS_SISTEMA'] || []
        };
      }
    } catch {}
    return initial;
  });
  const [view, setView] = useState('login'); // login, loading, dashboard, syncing, clients, erp, admin
  const [currentUser, setCurrentUser] = useState(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // 📢 Estados de Transmissão ao Vivo e Mural de Comunicados no Centro da Tela
  const [activeCenterBroadcast, setActiveCenterBroadcast] = useState(null);
  const [isAdminBroadcastOpen, setIsAdminBroadcastOpen] = useState(false);
  const [isBroadcastHistoryOpen, setIsBroadcastHistoryOpen] = useState(false);

  // Permissão estrita: Somente a Diretoria / Carla / Administrador fala no broadcast
  const canBroadcast = useMemo(() => {
    if (!currentUser) return false;
    const role = String(currentUser.role || '').toLowerCase();
    const username = String(currentUser.username || '').toLowerCase();
    return role === 'admin' || role === 'administrativo' || ['carla', 'carlaadmin', 'wmusete', 'weslleymuseti'].includes(username);
  }, [currentUser]);

  const unreadBroadcastCount = useMemo(() => {
    const list = (data?.['COMUNICADOS_SISTEMA'] || []).filter(m => m.ativo !== false);
    let seen = [];
    try {
      seen = JSON.parse(localStorage.getItem('YASMIN_SEEN_BROADCASTS') || '[]');
    } catch (e) {}
    return list.filter(m => !seen.includes(m.id)).length;
  }, [data?.['COMUNICADOS_SISTEMA']]);
  const [users, setUsers] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('users'));
      if (Array.isArray(saved) && saved.length > 0) {
        if (!saved.some(u => u.username === 'wmusete')) {
          return [{ username: 'wmusete', password: DEFAULT_MASTER_HASH, role: 'administrativo', authorized: true }, ...saved];
        }
        return saved;
      }
    } catch (e) {}
    return [{ username: 'wmusete', password: DEFAULT_MASTER_HASH, role: 'administrativo', authorized: true }];
  });

  // 🛡️ Monitoramento de Conectividade em Tempo Real & Auto-Sincronização Offline
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      processOfflineQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleSyncStatus = (e) => {
      if (e?.detail) {
        setOfflinePendingCount(e.detail.pendingCount || 0);
      }
    };
    const handleSyncFinished = () => {
      setShowSyncSuccessToast(true);
      setTimeout(() => setShowSyncSuccessToast(false), 5000);
    };
    const handleQuotaWarning = (e) => {
      const msg = e?.detail?.message || 'Modo economia do banco ativado temporariamente — operando via cache local.';
      setQuotaSavingNotice(msg);
      setTimeout(() => {
        setQuotaSavingNotice(prev => (prev === msg ? null : prev));
      }, 10000);
    };
    const handleStorageChange = (e) => {
      if (!e || e.key === OFFLINE_QUEUE_KEY || e.key === null) {
        const count = getOfflineQueue().length;
        setOfflinePendingCount(count);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('yasmin-sync-status', handleSyncStatus);
    window.addEventListener('yasmin-sync-finished', handleSyncFinished);
    window.addEventListener('yasmin-firestore-quota-warning', handleQuotaWarning);
    window.addEventListener('storage', handleStorageChange);

    // Limpeza de emergência preventiva para desocupar a cota de 5MB do localStorage
    try {
      const backupRaw = localStorage.getItem('YASMIN_OFFLINE_DATA_BACKUP');
      if (backupRaw && backupRaw.length > 1500000) {
        localStorage.removeItem('YASMIN_OFFLINE_DATA_BACKUP');
      }
    } catch {}

    if (typeof navigator !== 'undefined' && navigator.onLine) {
      processOfflineQueue();
    }

    // Auto-tentativa periódica a cada 60s se houver itens pendentes na fila de contingência
    const autoSyncInterval = setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine && getOfflineQueue().length > 0) {
        processOfflineQueue();
      }
    }, 60000);

    return () => {
      clearInterval(autoSyncInterval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('yasmin-sync-status', handleSyncStatus);
      window.removeEventListener('yasmin-sync-finished', handleSyncFinished);
      window.removeEventListener('yasmin-firestore-quota-warning', handleQuotaWarning);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  // Salva backup local seguro no localStorage para garantia de contingência total (com debounce)
  useEffect(() => {
    if (!data || !Object.keys(data).some(k => Array.isArray(data[k]) && data[k].length > 0)) return;
    const timer = setTimeout(() => {
      saveOfflineSnapshot(data);
    }, 2500);
    return () => clearTimeout(timer);
  }, [data]);

  // Migração transparente de senhas legadas em texto plano para Hash Criptográfico PBKDF2
  useEffect(() => {
    let isMounted = true;
    const upgradePasswords = async () => {
      let needsUpdate = false;
      const updatedList = await Promise.all(users.map(async (u) => {
        if (!isPasswordHashed(u.password)) {
          needsUpdate = true;
          const hashed = await hashPassword(u.password);
          return { ...u, password: hashed };
        }
        return u;
      }));
      if (needsUpdate && isMounted) {
        setUsers(updatedList);
      }
    };
    upgradePasswords();
    return () => { isMounted = false; };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('users', JSON.stringify(users));
    } catch (e) {}
  }, [users]);

  useEffect(() => {
    if (data['FLUXO_CAIXA'] && data['FLUXO_CAIXA'].length > 0) {
      localStorage.setItem('YASMIN_FLUXO_CAIXA', JSON.stringify(data['FLUXO_CAIXA']));
    }
  }, [data['FLUXO_CAIXA']]);

  // Sanitização e Remoção de Duplicidades em CONTAS_RECEBER (Lançamentos de Saldo Único que duplicam Parcelas de Boleto)
  useEffect(() => {
    const receberList = data?.['CONTAS_RECEBER'];
    if (!receberList || !Array.isArray(receberList) || receberList.length === 0) return;
    const fluxoCaixa = data?.['FLUXO_CAIXA'] || [];
    const salesData = data?.['Registro_Vendas'] || data?.['BD MARKETING'] || [];

    let hasChange = false;

    // Agrupa por cliente para identificar duplicidades e normalizar parcelas sem purga destrutiva
    const byClient = {};
    receberList.forEach(rawR => {
      // 🛡️ Fidelidade ao Banco de Dados: preserva com exatidão o status original do banco (CONTAS_RECEBER)
      const r = { ...rawR };

      const client = String(
        r['CLIENTE'] || r['NOME CLIENTE'] || r['NOME'] || r['Cliente'] ||
        r['PAGADOR'] || r['PAGADOR_NOME'] || r['TITULAR_PARCELA'] || r['PACIENTE'] ||
        r['RESPONSAVEL_NOME'] || r['RESPONSAVEL'] || r['Nome Completo'] ||
        r['CLIENTE_ID'] || r['CPF'] || r['OS'] || r['VENDA_OS'] || r['DOCUMENTO'] ||
        'CLIENTE_REGISTRADO'
      ).trim().toUpperCase();

      if (!r['CLIENTE'] && !r['NOME'] && !r['Cliente']) {
        r['CLIENTE'] = String(
          r['PAGADOR'] || r['PAGADOR_NOME'] || r['TITULAR_PARCELA'] || r['PACIENTE'] ||
          r['RESPONSAVEL_NOME'] || r['RESPONSAVEL'] || r['Nome Completo'] ||
          r['OS'] || r['VENDA_OS'] || r['DOCUMENTO'] || 'Cliente Registrado'
        ).trim();
      }

      if (!byClient[client]) byClient[client] = [];
      byClient[client].push(r);
    });

    const resultList = [];

    const normalizeReceberRow = (row) => {
      if (!row) return row;
      const copy = { ...row };
      if (/boleto|carnê|carne/i.test(copy.MEIO_PAGAMENTO || copy.meio_pagamento || '')) {
        copy.MEIO_PAGAMENTO = 'Boleto';
        if (copy.meio_pagamento) copy.meio_pagamento = 'Boleto';
      }
      if (copy.DOCUMENTO && /carnê|carne/i.test(copy.DOCUMENTO)) {
        copy.DOCUMENTO = copy.DOCUMENTO
          .replace(/(^|[^\p{L}])BOLETO\s*(?:DA\s*LOJA\s*)?(?:\/|\s+)?\s*CARN[EÊ]s?(?!\p{L})/gui, '$1BOLETO')
          .replace(/(^|[^\p{L}])CARN[EÊ]s?\s*(?:\/|\s+)?\s*BOLETO(?!\p{L})/gui, '$1BOLETO')
          .replace(/(^|[^\p{L}])CARN[EÊ]s?(?!\p{L})/gui, '$1BOLETO');
      }
      return copy;
    };

    Object.entries(byClient).forEach(([client, rows]) => {
      // Identifica se há parcelas de boleto (ex: BOLETO 1/12, etc.)
      const installmentRows = rows.filter(r => {
        const doc = String(r.DOCUMENTO || r.documento || '').toUpperCase();
        const desc = String(r.DESCRICAO || r.descricao || '').toUpperCase();
        return doc.includes('BOLETO') || doc.includes('CARNÊ') || doc.includes('PARCELA') || /\d+\/\d+/.test(doc) || /\d+\/\d+/.test(desc);
      });

      if (installmentRows.length > 1) {
        // Calcula soma das parcelas
        const installmentsSum = installmentRows.reduce((acc, r) => acc + parseSafeCurrency(r.VALOR || r.valor || 0), 0);

        rows.forEach(r => {
          const isInst = installmentRows.includes(r);
          const rVal = parseSafeCurrency(r.VALOR || r.valor || 0);
          const isPaid = isInstallmentActuallyPaid(r, { fluxoCaixa, salesData, receberList });

          // 🛡️ Não remove lançamentos de saldo se eles já estiverem quitados/pagos!
          const isDuplicateLumpSum = !isInst && !isPaid && 
            Math.abs(rVal - installmentsSum) < 2.0 && 
            (String(r.DOCUMENTO || '').toUpperCase().includes('SALDO') || String(r.DESCRICAO || '').toUpperCase().includes('VENDA OS') || String(r.MEIO_PAGAMENTO || '').toUpperCase().includes('BOLETO'));

          // 🛡️ Omitir linhas sintéticas 'Pendente' se já houver parcela 'Recebido' para esta mesma OS e número
          const isPendingAuto = String(r.id || '').startsWith('boleto_auto_') && !isPaid;
          if (isPendingAuto) {
            const rOS = String(r.VENDA_OS || r.OS || extractOSFromRow(r) || '').replace(/^#/, '').trim().toLowerCase();
            const rDoc = String(r.DOCUMENTO || r.documento || '').toLowerCase();
            const rDesc = String(r.DESCRICAO || r.descricao || '').toLowerCase();
            const rMatch = (rDoc + ' ' + rDesc).match(/(\d+)\s*(?:\/|de)\s*(\d+)/i) || (rDoc + ' ' + rDesc).match(/parcela\s*(\d+)/i);
            const rNum = rMatch ? parseInt(rMatch[1], 10) : null;

            const hasPaidDuplicate = rows.some(other => {
              if (other === r) return false;
              if (!isInstallmentActuallyPaid(other, { fluxoCaixa, salesData, receberList })) return false;
              const oOS = String(other.VENDA_OS || other.OS || extractOSFromRow(other) || '').replace(/^#/, '').trim().toLowerCase();
              const oDoc = String(other.DOCUMENTO || other.documento || '').toLowerCase();
              const oDesc = String(other.DESCRICAO || other.descricao || '').toLowerCase();
              const oMatch = (oDoc + ' ' + oDesc).match(/(\d+)\s*(?:\/|de)\s*(\d+)/i) || (oDoc + ' ' + oDesc).match(/parcela\s*(\d+)/i);
              const oNum = oMatch ? parseInt(oMatch[1], 10) : null;
              if (rOS && oOS && rOS === oOS && rNum && oNum && rNum === oNum) return true;
              return false;
            });

            if (hasPaidDuplicate) {
              hasChange = true;
              return;
            }
          }

          if (isDuplicateLumpSum) {
            // Se houver saldo consolidado concomitante às parcelas discriminadas, preserva em memória ou vincula
            hasChange = true;
          } else {
            // Normaliza as parcelas para que a tabela exiba perfeitamente
            if (isInst) {
              const enriched = normalizeReceberRow(r);
              if (!enriched.MEIO_PAGAMENTO && !enriched.meio_pagamento) {
                enriched.MEIO_PAGAMENTO = 'Boleto';
                enriched.meio_pagamento = 'Boleto';
              }
              if (!enriched.DATA_VENCIMENTO && enriched['DATA VENCIMENTO']) {
                enriched.DATA_VENCIMENTO = enriched['DATA VENCIMENTO'];
              }
              if (!enriched['DATA VENCIMENTO'] && enriched.DATA_VENCIMENTO) {
                enriched['DATA VENCIMENTO'] = enriched.DATA_VENCIMENTO;
              }
              if (!enriched.DESCRICAO && enriched.DOCUMENTO) {
                enriched.DESCRICAO = enriched.DOCUMENTO;
                enriched.descricao = enriched.DOCUMENTO;
              }
              resultList.push(enriched);
            } else {
              resultList.push(normalizeReceberRow(r));
            }
          }
        });
      } else {
        rows.forEach(r => resultList.push(normalizeReceberRow(r)));
      }
    });

    if (hasChange) {
      setData(prev => {
        if (areDataListsEqual(prev?.['CONTAS_RECEBER'], resultList)) return prev;
        return {
          ...prev,
          'CONTAS_RECEBER': resultList
        };
      });
    }
  }, [data?.['CONTAS_RECEBER'], data?.['FLUXO_CAIXA'], data?.['Registro_Vendas'], isConfigured]);

  const [selectedRow, setSelectedRow] = useState(null);
  const [editingRowData, setEditingRowData] = useState(null);
  const [addingRowData, setAddingRowData] = useState(null); // { sheetName, row }
  const [clientInitialTab, setClientInitialTab] = useState('todos');
  const fileInputRef = useRef(null);

  // Utilitário: verifica se uma linha possui dados reais e significativos
  const isMeaningfulRow = (row) => {
    if (!row || typeof row !== 'object') return false;
    return Object.entries(row).some(([k, v]) => {
      if (v === null || v === undefined || v === '') return false;
      const s = String(v).trim();
      return s !== '' && s !== '—' && s !== '-' && s !== '#N/A' && s !== 'Sem Registro na Base Antiga';
    });
  };

  // Utilitário: parseia uma aba detectando a linha de cabeçalho real
  const parseSheet = (ws) => {
    const raw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (!raw || raw.length === 0) return [];

    let headerIdx = 0;
    let maxNonEmpty = 0;
    for (let i = 0; i < Math.min(raw.length, 15); i++) {
      const count = raw[i].filter(c => c !== '' && c !== null && c !== undefined && String(c).trim() !== '').length;
      if (count > maxNonEmpty) {
        maxNonEmpty = count;
        headerIdx = i;
      }
    }

    const headers = raw[headerIdx].map((h, i) => (h !== '' && h !== null && h !== undefined ? String(h).trim() : `COL_${i}`));
    const dataRows = raw.slice(headerIdx + 1);

    return dataRows
      .map(row => {
        const obj = {};
        headers.forEach((h, i) => { obj[h] = row[i] !== undefined ? row[i] : ''; });
        return obj;
      })
      .filter(isMeaningfulRow);
  };

  // Utilitário para gerar chave única do item (para garantir exclusão permanente e não recarregar)
  const getItemKey = (row) => {
    if (!row || typeof row !== 'object') return '';
    if (row.id) return `id:${row.id}`;
    if (row._id) return `id:${row._id}`;
    if (row.DOCUMENTO) return `doc:${row.DOCUMENTO}_${row.VALOR || ''}_${row.DATA_VENCIMENTO || row['DATA VENCIMENTO'] || ''}`;
    // Ordem de Serviço possui prioridade absoluta como identificador único de venda
    const os = String(row['OS'] || row['OS DA VENDA'] || row['OS da COMPRA'] || row['VENDA_OS'] || row['numeroOS'] || row['osNumber'] || '').trim();
    if (os && os !== '—') return `os:${os}`;
    const sku = String(row['REFERENCIA_SKU'] || row['referencia_sku'] || '').trim();
    if (sku) return `sku:${sku}`;
    const cpf = String(row['CPF / CNPJ'] || row['CPF'] || '').replace(/\D/g, '');
    if (cpf && cpf.length >= 7) return `cpf:${cpf}`;
    const name = String(row['Nome Completo'] || row['NOME'] || row['NOME DO CLIENTE'] || row['CLIENTE'] || '').trim().toLowerCase();
    const tel = String(row['WhatsApp'] || row['TELEFONE'] || row['TELEFONE CLIENTE'] || '').replace(/\D/g, '');
    if (name && tel) return `name_tel:${name}_${tel}`;
    if (name) return `name:${name}`;
    try {
      return JSON.stringify(row);
    } catch {
      return '';
    }
  };

  // 🛡️ Sincronização Simétrica Obrigatória de Aliases (AGENTS.md)
  const syncRowAliases = (row, sheetName, oldRow) => {
    if (!row || typeof row !== 'object') return row;
    const synced = { ...row };

    // 1. Sincronização Canônica Universal
    if (Array.isArray(CANONICAL_ALIASES)) {
      CANONICAL_ALIASES.forEach(group => {
        // 🛡️ No FLUXO_CAIXA, VALOR é a entrada/recebimento imediato e VALOR TOTAL é o total da OS: NUNCA misturar!
        if (sheetName === 'FLUXO_CAIXA' && group.id === 'valor') {
          return;
        }
        // Se houver oldRow, prioriza o campo especificamente editado pelo usuário para que aliases legados não sobrescrevam a edição
        let changedVal = undefined;
        let hasExplicitChange = false;
        if (oldRow && typeof oldRow === 'object') {
          for (const key of group.keys) {
            if (row[key] !== undefined && row[key] !== oldRow[key]) {
              changedVal = row[key];
              hasExplicitChange = true;
              break;
            }
          }
        }

        let val = changedVal;
        if (!hasExplicitChange) {
          for (const key of group.keys) {
            if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
              val = row[key];
              break;
            }
          }
        }
        if (val !== undefined) {
          group.keys.forEach(k => {
            if (row[k] !== undefined || synced[k] !== undefined || (oldRow && oldRow[k] !== undefined)) {
              synced[k] = val;
            }
          });
        }
      });
    }

    // 2. Clientes (CLIENTES_CADASTRADOS)
    if (sheetName === 'CLIENTES_CADASTRADOS' || row['Nome Completo'] || row['CPF / CNPJ']) {
      // Remove campos computados de UI antes de sincronizar/salvar
      delete synced._totalRecebidoERP;
      delete synced._totalPendenteERP;
      delete synced._totalVencidoERP;
      delete synced._qtdBoletos;
      delete synced._docId;

      const nome = synced['Nome Completo'] || synced['NOME'] || synced['CLIENTE'] || synced['Nome'];
      if (nome) {
        synced['Nome Completo'] = nome;
        synced['NOME'] = nome;
        synced['Nome'] = nome;
        synced['CLIENTE'] = nome;
      }
      const cpf = synced['CPF / CNPJ'] || synced['CPF'] || synced['CNPJ'];
      if (cpf) {
        synced['CPF / CNPJ'] = cpf;
        synced['CPF'] = cpf;
      }
      const tel = synced['WhatsApp'] || synced['TELEFONE'] || synced['TELEFONE CLIENTE'] || synced['Celular'];
      if (tel) {
        synced['WhatsApp'] = tel;
        synced['TELEFONE'] = tel;
        synced['TELEFONE CLIENTE'] = tel;
        synced['Celular'] = tel;
      }
      const end = synced['Rua'] || synced['RUA'] || synced['ENDEREÇO'] || synced['Endereço'];
      if (end) {
        synced['Rua'] = end;
        synced['RUA'] = end;
        synced['ENDEREÇO'] = end;
      }
      const cid = synced['Cidade'] || synced['CIDADE'] || synced['UNIDADE'] || synced['Loja'] || synced['LOJA'];
      if (cid) {
        synced['Cidade'] = cid;
        synced['CIDADE'] = cid;
      }
      const est = synced['Estado'] || synced['ESTADO'] || synced['UF'];
      if (est) {
        synced['Estado'] = est;
        synced['ESTADO'] = est;
        synced['UF'] = est;
      }
    }

    // 3. Vendas e OSs (Registro_Vendas, BD MARKETING, etc.)
    if (['Registro_Vendas', 'BD MARKETING', 'VENDAS'].includes(sheetName) || row['OS DA VENDA'] || row['OS'] || row['numeroOS']) {
      const osAliases = ['OS DA VENDA', 'OS', 'VENDA_OS', 'OS da COMPRA', 'OS da VENDA', 'Nº DA OS', 'Num OS', 'numeroOS', 'osNumber', 'osNumero', 'os'];
      let oldOsNum = '';
      if (oldRow && typeof oldRow === 'object') {
        for (const k of osAliases) {
          if (oldRow[k] && String(oldRow[k]).trim()) {
            oldOsNum = String(oldRow[k]).trim();
            break;
          }
        }
      }
      const osNum = synced['OS DA VENDA'] || synced['OS'] || synced['VENDA_OS'] || synced['OS da COMPRA'] || synced['OS da VENDA'] || synced['Nº DA OS'] || synced['Num OS'] || synced['numeroOS'] || synced['osNumber'] || synced['osNumero'] || synced['os'];
      if (osNum) {
        osAliases.forEach(k => { synced[k] = osNum; });
        if (Array.isArray(synced['allLinkedOS']) && oldOsNum && oldOsNum !== String(osNum).trim()) {
          synced['allLinkedOS'] = synced['allLinkedOS'].map(item =>
            String(item || '').trim().toUpperCase() === oldOsNum.toUpperCase() ? osNum : item
          );
        }
      }
      const pacAliases = ['PACIENTE', 'NOME_BENEFICIARIO', 'CLIENTE_BENEFICIARIO', 'nomePessoa', 'beneficiario', 'pacienteNome'];
      const pacExplicitlyCleared = Boolean(
        oldRow &&
        pacAliases.some(k => row[k] !== undefined && row[k] === '' && oldRow[k]) &&
        pacAliases.every(k => row[k] === undefined || row[k] === '' || row[k] === oldRow[k])
      );
      if (pacExplicitlyCleared) {
        pacAliases.forEach(k => { synced[k] = ''; });
      } else {
        const pac = synced['PACIENTE'] || synced['NOME_BENEFICIARIO'] || synced['CLIENTE_BENEFICIARIO'] || synced['nomePessoa'] || synced['beneficiario'] || synced['pacienteNome'];
        if (pac) {
          pacAliases.forEach(k => { synced[k] = pac; });
        }
      }
      const nomeCliente = synced['CLIENTE'] || synced['NOME CLIENTE'] || synced['NOME'] || synced['Nome Completo'] || synced['Cliente'] || synced['cliente'];
      if (nomeCliente) {
        synced['CLIENTE'] = nomeCliente;
        synced['NOME CLIENTE'] = nomeCliente;
        synced['NOME'] = nomeCliente;
        synced['Cliente'] = nomeCliente;
      }
      const lojaUnidade = synced['LOJA'] || synced['CIDADE'] || synced['UNIDADE'] || synced['cidade'] || synced['loja'] || synced['unidade'];
      if (lojaUnidade) {
        synced['LOJA'] = lojaUnidade;
        synced['CIDADE'] = lojaUnidade;
        synced['UNIDADE'] = lojaUnidade;
        synced['cidade'] = lojaUnidade;
        synced['loja'] = lojaUnidade;
        synced['unidade'] = lojaUnidade;
      }
      const cpfVal = synced['CLIENTE_CPF'] || synced['CPF'] || synced['CPF / CNPJ'] || synced['cpf'];
      if (cpfVal) {
        synced['CLIENTE_CPF'] = cpfVal;
        synced['CPF'] = cpfVal;
        synced['CPF / CNPJ'] = cpfVal;
      }
      const telVal = synced['TELEFONE'] || synced['TELEFONE CLIENTE'] || synced['WhatsApp'] || synced['Celular'];
      if (telVal) {
        synced['TELEFONE'] = telVal;
        synced['TELEFONE CLIENTE'] = telVal;
        synced['WhatsApp'] = telVal;
      }
      // Garante que STATUS_OS editado na OS nunca seja sobrescrito por STATUS antigo de outro alias
      if (row['STATUS_OS'] !== undefined && row['STATUS_OS'] !== '') {
        synced['STATUS_OS'] = row['STATUS_OS'];
        synced['SITUAÇÃO'] = row['STATUS_OS'];
        if (synced['STATUS'] !== undefined) synced['STATUS'] = row['STATUS_OS'];
      }
      // Garante sincronização bidirecional de FORMAS_PAGAMENTO / FORMA_PAGTO / MEIO_PAGAMENTO
      const fpAliases = ['FORMAS_PAGAMENTO', 'FORMA_PAGTO', 'MEIO_PAGAMENTO', 'FORMA DE PAGAMENTO', 'FORMA_PAGAMENTO', 'formasPagamento'];
      let changedFp = undefined;
      if (oldRow && typeof oldRow === 'object') {
        for (const k of fpAliases) {
          if (row[k] !== undefined && row[k] !== oldRow[k]) {
            changedFp = row[k];
            break;
          }
        }
      } else if (row['FORMAS_PAGAMENTO'] !== undefined) {
        changedFp = row['FORMAS_PAGAMENTO'];
      }
      if (changedFp !== undefined) {
        synced['FORMAS_PAGAMENTO'] = changedFp;
        synced['FORMA_PAGTO'] = changedFp;
        if (synced['MEIO_PAGAMENTO'] !== undefined) synced['MEIO_PAGAMENTO'] = changedFp;
        if (synced['FORMA DE PAGAMENTO'] !== undefined) synced['FORMA DE PAGAMENTO'] = changedFp;
        if (synced['FORMA_PAGAMENTO'] !== undefined) synced['FORMA_PAGAMENTO'] = changedFp;
        if (synced['formasPagamento'] !== undefined) synced['formasPagamento'] = changedFp;
      }
    }

    return synced;
  };

  const isSafeDeletedKey = (key) => {
    const k = String(key || '').trim().toLowerCase();
    if (!k) return false;
    // Bloqueia chaves genéricas que poderiam ocultar vários clientes/OSs legítimas
    if (k === 'name:' || k === 'name:cliente' || k === 'name:consumidor' || k === 'name:sem nome') return false;
    if (k === 'cpf:' || k === 'cpf:00000000000' || k === 'os:' || k === 'os:—' || k === 'sku:') return false;
    if (k.startsWith('name:') && k.slice(5).trim().length < 4) return false;
    if (k.startsWith('os:') && k.slice(3).trim().length < 2) return false;
    if (k.startsWith('cpf:') && k.slice(4).replace(/\D/g, '').length < 7) return false;
    return true;
  };

  const getDeletedKeys = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem('YASMIN_DELETED_KEYS') || '[]');
      return Array.isArray(parsed) ? parsed.filter(isSafeDeletedKey) : [];
    } catch {
      return [];
    }
  };

  const addDeletedKey = (key) => {
    if (!key || !isSafeDeletedKey(key)) return;
    const current = getDeletedKeys();
    if (!current.includes(key)) {
      const updated = [...current, key];
      localStorage.setItem('YASMIN_DELETED_KEYS', JSON.stringify(updated));
    }
  };

  // 🛡️ Watchdog de segurança máxima: garante que a tela de splash inicial NUNCA fique presa por mais de 2.0s
  useEffect(() => {
    const watchdogTimer = setTimeout(() => {
      setIsInitialLoading(false);
    }, 2000);
    return () => clearTimeout(watchdogTimer);
  }, []);

  // 🚀 Hidratação instantânea da interface a partir do Cache Mestre IndexedDB (0 leituras de rede)
  useEffect(() => {
    let isMounted = true;
    loadMasterCache().then(cached => {
      if (!isMounted || !cached || typeof cached !== 'object') return;
      setData(prev => {
        let hasAnyUpdate = false;
        const merged = { ...prev };
        Object.keys(cached).forEach(col => {
          if (Array.isArray(cached[col]) && cached[col].length > 0) {
            const prevLen = prev[col]?.length || 0;
            // Se o estado atual estiver vazio, tiver menos dados ou tamanho igual (com dados editados persistidos)
            if (prevLen === 0 || cached[col].length >= prevLen || prevLen === 100) {
              merged[col] = cached[col];
              hasAnyUpdate = true;
            }
          }
        });
        return hasAnyUpdate ? merged : prev;
      });
    }).catch(err => {
      console.warn('Aviso ao hidratar dados do IndexedDB:', err);
    });
    return () => { isMounted = false; };
  }, []);

  // Carrega automaticamente a planilha base com os dados históricos somente após autenticação bem-sucedida
  useEffect(() => {
    if (!currentUser) {
      setIsInitialLoading(false);
      return;
    }

    let isMounted = true;
    const autoLoad = async () => {
      const controller = new AbortController();
      const abortTimeout = setTimeout(() => controller.abort(), 2500);
      try {
        const res = await fetch(encodeURI('/YASMIN ÓTICA.Sheets.xlsx?v=' + Date.now()), { signal: controller.signal });
        clearTimeout(abortTimeout);
        if (!res.ok) {
          if (isMounted) setIsInitialLoading(false);
          return;
        }
        const arrayBuffer = await res.arrayBuffer();
        const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true });
        const sheets = {};
        const deletedKeys = getDeletedKeys();
        const financialCleared = localStorage.getItem('YASMIN_FINANCIAL_AND_OS_CLEARED') === 'true';
        wb.SheetNames.forEach(name => {
          // Se o financeiro e OS foram zerados para produção, não recarrega vendas e contas antigas da planilha base
          if (financialCleared && ['Registro_Vendas', 'BD MARKETING', 'Controle_Parcelas', 'RELATÓRIO PARCELAS', 'CONTAS_PAGAR', 'CONTAS_RECEBER', 'FLUXO_CAIXA'].includes(name)) {
            return;
          }
          const rows = parseSheet(wb.Sheets[name]);
          const cleanRows = rows.filter(r => !deletedKeys.includes(getItemKey(r)));
          if (cleanRows.length > 0) sheets[name] = cleanRows;
        });
        if (isMounted) {
          setData(prev => {
            const merged = { ...sheets, ...prev };
            return merged;
          });
        }
      } catch (err) {
        clearTimeout(abortTimeout);
        console.warn('Aviso: Planilha base não carregada ou timeout atingido, usando apenas banco na nuvem.', err);
      } finally {
        setTimeout(() => {
          if (isMounted) setIsInitialLoading(false);
        }, 500);
      }
    };
    autoLoad();
    return () => { isMounted = false; };
  }, [currentUser?.username]);

  // Carrega automaticamente do Firebase ao iniciar e escuta atualizações ao vivo somente após login
  useEffect(() => {
    if (!isConfigured || !currentUser) return;

    const unsubscribe = subscribeToCollections((newData, changedCol) => {
      // Coleta chaves deletadas do Firestore se houver
      if (newData['DELETED_ITEMS'] && newData['DELETED_ITEMS'].length > 0) {
        newData['DELETED_ITEMS'].forEach(d => {
          if (d.key) addDeletedKey(d.key);
        });
      }

      const deletedKeys = getDeletedKeys();
      let financialCleared = localStorage.getItem('YASMIN_FINANCIAL_AND_OS_CLEARED') === 'true';

      // Quando o firebase retorna dados, atualizamos o state central sincronizado
      setData(prev => {
        let hasAnyChange = false;
        const merged = { ...prev };
        const keysToUpdate = changedCol ? [changedCol] : Object.keys(newData);
        const isRowDeleted = (r) => {
          const rowKey = getItemKey(r);
          if (!rowKey || !isSafeDeletedKey(rowKey)) return false;
          const hasRealId = Boolean(r?.id || r?._id);
          if (hasRealId && !rowKey.startsWith('id:')) return false;
          return deletedKeys.includes(rowKey);
        };
        keysToUpdate.forEach(key => {
          if (key === 'DELETED_ITEMS' || key === 'USUARIOS') return;
          // Coleções sincronizadas do Firebase sobrescrevem o estado local
          let list = (newData[key] || []).filter(r => !isRowDeleted(r));
          if (key === 'CAD_LENTES') {
            list = normalizeLentesAllDigital(list);
          }
          if (!areDataListsEqual(prev[key], list)) {
            merged[key] = list;
            hasAnyChange = true;
          }
        });

        if (financialCleared) {
          const clearedAtMs = Number(localStorage.getItem('YASMIN_FINANCIAL_AND_OS_CLEARED_AT') || 0);
          const hasRealCloudSales = ['Registro_Vendas', 'BD MARKETING'].some(k =>
            Array.isArray(merged[k]) && merged[k].some(item => item && typeof item === 'object' && (item.id || item._id))
          );

          // 🛡️ Auto-cura: flag legada sem timestamp nunca pode apagar registros reais da nuvem para sempre
          if (clearedAtMs <= 0 && hasRealCloudSales) {
            try {
              localStorage.removeItem('YASMIN_FINANCIAL_AND_OS_CLEARED');
            } catch {}
            financialCleared = false;
          } else if (clearedAtMs > 0) {
            const filterPostClear = (arr) => {
              if (!Array.isArray(arr) || arr.length === 0) return [];
              return arr.filter(item => {
                if (!item || typeof item !== 'object') return false;
                const srvMs = typeof item._serverUpdatedAt?.toMillis === 'function'
                  ? item._serverUpdatedAt.toMillis()
                  : (typeof item._serverUpdatedAt?.seconds === 'number' ? item._serverUpdatedAt.seconds * 1000 : 0);
                const ts = Number(item._updatedAtMs || srvMs || item.timestamp || 0);
                return ts > clearedAtMs;
              });
            };
            ['Registro_Vendas', 'CONTAS_RECEBER', 'CONTAS_PAGAR', 'FLUXO_CAIXA', 'BD MARKETING'].forEach(k => {
              if (Array.isArray(merged[k]) && merged[k].length > 0) {
                const kept = filterPostClear(merged[k]);
                if (kept.length !== merged[k].length) {
                  merged[k] = kept;
                  hasAnyChange = true;
                }
              }
            });
          }
        }

        return hasAnyChange ? merged : prev;
      });

      if (newData['VOUCHERS'] && Array.isArray(newData['VOUCHERS']) && newData['VOUCHERS'].length > 0) {
        try {
          localStorage.setItem('YASMIN_VOUCHERS', JSON.stringify(newData['VOUCHERS']));
        } catch {}
      }

      // Sincronização e persistência seguras (sem purgas automáticas que apaguem registros de clientes ou parcelas)
      if (isConfigured && !hasCleanedStephanieCloudRef.current) {
        hasCleanedStephanieCloudRef.current = true;
      }
      
      // Update users somente quando a coleção USUARIOS sofreu atualização (previne churn e consumo elevado a cada venda/movimento)
      if (!changedCol || changedCol === 'USUARIOS') {
        const remoteUsers = newData['USUARIOS'];
        if (Array.isArray(remoteUsers)) {
          setUsers(prevUsers => {
            const reconciled = reconcileUsers(remoteUsers, prevUsers, getOfflineQueue());
            if (areUserListsEqual(prevUsers, reconciled)) {
              return prevUsers;
            }
            try {
              localStorage.setItem('users', JSON.stringify(reconciled));
            } catch (storageErr) {
              console.warn('Aviso ao atualizar users no localStorage:', storageErr);
            }
            return reconciled;
          });
        }
      }
    }, currentUser);

    return () => unsubscribe();
  }, [currentUser?.username, currentUser?.role]);

  // 📢 Monitoramento Reativo de Comunicados ao Vivo (via fluxo único de subscribeToCollections — sem listener duplicado no Firestore!)
  useEffect(() => {
    if (!currentUser) return;
    const rawList = Array.isArray(data?.['COMUNICADOS_SISTEMA']) ? data['COMUNICADOS_SISTEMA'] : [];
    if (rawList.length === 0) return;

    const sortedActive = [...rawList]
      .filter(m => m && m.ativo !== false)
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    if (sortedActive.length > 0) {
      const latest = sortedActive[0];
      let seen = [];
      try {
        seen = JSON.parse(localStorage.getItem('YASMIN_SEEN_BROADCASTS') || '[]');
      } catch (e) {}

      const isRecent = latest.timestamp && (Date.now() - latest.timestamp) < (24 * 60 * 60 * 1000);
      if (!seen.includes(latest.id) && isRecent) {
        setActiveCenterBroadcast(latest);
      }
    }
  }, [data?.['COMUNICADOS_SISTEMA'], currentUser?.username]);

  const handleSendBroadcast = async (payload) => {
    setData(prev => {
      const list = [payload, ...(prev?.['COMUNICADOS_SISTEMA'] || []).filter(m => m?.id !== payload.id)]
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      saveCollectionToIndexedDb('COMUNICADOS_SISTEMA', list).catch(() => {});
      return { ...prev, 'COMUNICADOS_SISTEMA': list };
    });
    await saveDocument('COMUNICADOS_SISTEMA', payload, payload.id);
    try {
      const seen = JSON.parse(localStorage.getItem('YASMIN_SEEN_BROADCASTS') || '[]');
      if (!seen.includes(payload.id)) {
        seen.push(payload.id);
        localStorage.setItem('YASMIN_SEEN_BROADCASTS', JSON.stringify(seen));
      }
    } catch (e) {}
    setActiveCenterBroadcast(payload);
  };

  const handleDeleteBroadcast = async (id) => {
    setData(prev => {
      const list = (prev?.['COMUNICADOS_SISTEMA'] || []).filter(m => m?.id !== id);
      saveCollectionToIndexedDb('COMUNICADOS_SISTEMA', list).catch(() => {});
      return { ...prev, 'COMUNICADOS_SISTEMA': list };
    });
    if (deleteDocument) {
      await deleteDocument('COMUNICADOS_SISTEMA', id);
    }
    if (activeCenterBroadcast?.id === id) {
      setActiveCenterBroadcast(null);
    }
  };

  const handleRebroadcast = async (item) => {
    const now = new Date();
    const updated = {
      ...item,
      timestamp: Date.now(),
      dataHora: now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    };
    setData(prev => {
      const list = [updated, ...(prev?.['COMUNICADOS_SISTEMA'] || []).filter(m => m?.id !== item.id)]
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      saveCollectionToIndexedDb('COMUNICADOS_SISTEMA', list).catch(() => {});
      return { ...prev, 'COMUNICADOS_SISTEMA': list };
    });
    try {
      let seen = JSON.parse(localStorage.getItem('YASMIN_SEEN_BROADCASTS') || '[]');
      seen = seen.filter(i => i !== item.id);
      localStorage.setItem('YASMIN_SEEN_BROADCASTS', JSON.stringify(seen));
    } catch (e) {}
    await saveDocument('COMUNICADOS_SISTEMA', updated, item.id);
    setActiveCenterBroadcast(updated);
  };

  const handleDismissCenterBroadcast = () => {
    if (activeCenterBroadcast?.id) {
      try {
        const seen = JSON.parse(localStorage.getItem('YASMIN_SEEN_BROADCASTS') || '[]');
        if (!seen.includes(activeCenterBroadcast.id)) {
          seen.push(activeCenterBroadcast.id);
          localStorage.setItem('YASMIN_SEEN_BROADCASTS', JSON.stringify(seen));
        }
      } catch (e) {}
    }
    setActiveCenterBroadcast(null);
  };

  const handleUpdateUserPassword = async (username, newHash) => {
    const cleanUser = String(username).toLowerCase().trim();
    const existing = (users || []).find(u => u.username?.toLowerCase().trim() === cleanUser);
    const targetUser = existing || {
      username: cleanUser,
      role: currentUser?.role || 'vendedor',
      city: currentUser?.city || currentUser?.assignedStore || '',
      authorized: true
    };
    const effectiveCity = targetUser.city || targetUser.assignedStore || currentUser?.city || currentUser?.assignedStore || '';

    // 1. Grava e sincroniza diretamente no Firestore (Banco de Dados em Nuvem) com timeout e fallback offline
    let syncResult = null;
    try {
      syncResult = await syncUserPasswordToFirestore(cleanUser, newHash, {
        ...targetUser,
        city: effectiveCity,
        assignedStore: effectiveCity
      });
    } catch (e) {
      console.warn('Aviso ao sincronizar senha com Firestore:', e);
      syncResult = { success: true, savedInCloud: false };
    }

    const nowIso = syncResult?.userDoc?.updatedAt || new Date().toISOString();

    // 2. Atualiza estado e cache local com o mesmo timestamp exato
    setUsers(prev => {
      const updated = prev.map(u => {
        if (u.username?.toLowerCase().trim() === cleanUser) {
          return { ...u, username: cleanUser, password: newHash, city: effectiveCity, assignedStore: effectiveCity, updatedAt: nowIso };
        }
        return u;
      });
      if (!updated.some(u => u.username?.toLowerCase().trim() === cleanUser)) {
        updated.push({ ...targetUser, username: cleanUser, password: newHash, city: effectiveCity, assignedStore: effectiveCity, updatedAt: nowIso });
      }
      try {
        localStorage.setItem('users', JSON.stringify(updated));
      } catch {}
      return updated;
    });

    if (currentUser && currentUser.username?.toLowerCase().trim() === cleanUser) {
      setCurrentUser(prev => ({ ...prev, password: newHash, city: effectiveCity, assignedStore: effectiveCity }));
    }

    return syncResult;
  };

  const handleDataLoaded = (loadedData) => {
    // Legacy support para importar arquivo se precisar (opcional)
    setView('syncing');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSyncComplete = (syncedData) => {
    setView('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = () => {
    setCurrentUser(null);
    setActiveCenterBroadcast(null);
    setIsAdminBroadcastOpen(false);
    setIsBroadcastHistoryOpen(false);
    setData({
      'CLIENTES_CADASTRADOS': [],
      'Registro_Vendas': [],
      'CAD_LENTES': [],
      'CAD_ARMACOES': [],
      'CAD_BRINDES': [],
      'CONTAS_PAGAR': [],
      'CONTAS_RECEBER': [],
      'VOUCHERS': [],
      'FLUXO_CAIXA': [],
      'COMUNICADOS_SISTEMA': []
    });
    setIsDrawerOpen(false);
    setView('login');
  };

  // 🛡️ Sincronização Financeira Global para edições de CONTAS_RECEBER / CONTAS_PAGAR vindas do Dashboard ou Busca Global
  const handleGlobalFinancialRowUpdate = async (sheetName, oldRow, newRow) => {
    const res = await handleRowUpdate(sheetName, oldRow, newRow);
    if (res && res.ok === false) return res;

    const parseCurrLocal = (v) => {
      if (v === null || v === undefined || v === '') return 0;
      if (typeof v === 'number') return isNaN(v) ? 0 : v;
      let s = String(v).replace(/R\$\s?/g, '').trim();
      if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
      const n = parseFloat(s);
      return isNaN(n) ? 0 : n;
    };

    if (sheetName === 'CONTAS_RECEBER') {
      const oldSt = String(oldRow?.STATUS || oldRow?.status || '').trim().toLowerCase();
      const newSt = String(newRow?.STATUS || newRow?.status || '').trim().toLowerCase();
      const wasPaid = ['recebido', 'pago', 'liquidado'].includes(oldSt);
      const isPaid = ['recebido', 'pago', 'liquidado'].includes(newSt);
      const valNum = parseCurrLocal(newRow?.VALOR || newRow?.valor || oldRow?.VALOR || oldRow?.valor);
      const nowL = new Date();
      const todayIsoL = `${nowL.getFullYear()}-${String(nowL.getMonth() + 1).padStart(2, '0')}-${String(nowL.getDate()).padStart(2, '0')}`;
      const payDateRaw = newRow?.DATA_PAGAMENTO || newRow?.DATA_RECEBIMENTO || todayIsoL;
      const isoPay = /^\d{4}-\d{2}-\d{2}/.test(payDateRaw) ? payDateRaw.slice(0, 10) : (/^\d{2}\/\d{2}\/\d{4}$/.test(payDateRaw) ? payDateRaw.split('/').reverse().join('-') : todayIsoL);
      const brPay = isoPay.split('-').reverse().join('/');
      const targetId = newRow?.id || oldRow?.id || '';
      const fluxoList = Array.isArray(data?.['FLUXO_CAIXA']) ? data['FLUXO_CAIXA'] : [];
      const linkedCash = fluxoList.filter(m => m && String(m.tipo || '').toUpperCase() === 'RECEBIMENTO' && targetId && (m.installmentId === targetId || m.parcelaId === targetId));

      if (!wasPaid && isPaid && newRow?.CONTAR_NO_CAIXA !== 'Não' && linkedCash.length === 0) {
        await handleAddRow('FLUXO_CAIXA', {
          id: `mov_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
          installmentId: targetId,
          parcelaId: targetId,
          osNumero: newRow?.VENDA_OS || newRow?.OS || '',
          tipo: 'RECEBIMENTO',
          dataHora: `${isoPay}T${nowL.toTimeString().slice(0, 8)}`,
          timestamp: Date.now(),
          data: brPay,
          DATA: brPay,
          hora: nowL.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
          HORA: nowL.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
          unidade: newRow?.CIDADE || newRow?.LOJA || newRow?.UNIDADE || currentUser?.city || 'Cajati',
          operador: currentUser?.username || 'Sistema',
          valor: valNum,
          formaPagamento: newRow?.MEIO_PAGAMENTO || newRow?.FORMA_PAGAMENTO || 'DINHEIRO',
          motivo: `Recebimento - ${newRow?.CLIENTE || 'Cliente'}`,
          detalhes: newRow?.DOCUMENTO || newRow?.DESCRICAO || 'Recebimento de Parcela',
          cliente: newRow?.CLIENTE || 'Cliente',
          CLIENTE_ID: newRow?.CLIENTE_ID || '',
          CLIENTE_CPF: newRow?.CLIENTE_CPF || newRow?.CPF || '',
          CPF: newRow?.CLIENTE_CPF || newRow?.CPF || ''
        }).catch(() => {});
      } else if (wasPaid && !isPaid && linkedCash.length > 0) {
        for (const m of linkedCash) {
          await handleDeleteRow('FLUXO_CAIXA', m).catch(() => {});
        }
      }

      // Recalcula Valor Devido do cliente vinculado
      const clientsList = Array.isArray(data?.['CLIENTES_CADASTRADOS']) ? data['CLIENTES_CADASTRADOS'] : [];
      const matchedCli = clientsList.find(c => isSameClient(c, newRow));
      if (matchedCli) {
        const nextReceber = (data?.['CONTAS_RECEBER'] || []).map(r => (r === oldRow || (oldRow?.id && r?.id === oldRow.id)) ? newRow : r);
        const openInvs = nextReceber.filter(r => {
          const st = String(r?.STATUS || r?.status || 'Pendente').trim().toLowerCase();
          return r && isSameClient(matchedCli, r) && !['recebido', 'pago', 'liquidado', 'cancelado', 'reparcelado', 'substituido'].includes(st);
        });
        const nextDebt = openInvs.reduce((s, r) => s + parseCurrLocal(r.VALOR || r.valor), 0);
        await handleRowUpdate('CLIENTES_CADASTRADOS', matchedCli, {
          ...matchedCli,
          'Valor Devido': nextDebt.toFixed(2).replace('.', ','),
          'Status de Pagamento': nextDebt <= 0 ? 'Em dia' : (matchedCli['Status de Pagamento'] === 'Inadimplente' ? 'Inadimplente' : 'Pendente')
        }).catch(() => {});
      }
    } else if (sheetName === 'CONTAS_PAGAR') {
      const oldSt = String(oldRow?.STATUS || oldRow?.status || '').trim().toLowerCase();
      const newSt = String(newRow?.STATUS || newRow?.status || '').trim().toLowerCase();
      const wasPaid = ['pago', 'liquidado', 'recebido'].includes(oldSt);
      const isPaid = ['pago', 'liquidado', 'recebido'].includes(newSt);
      const valNum = parseCurrLocal(newRow?.VALOR || newRow?.valor || oldRow?.VALOR || oldRow?.valor);
      const targetId = newRow?.id || oldRow?.id || '';
      const fluxoList = Array.isArray(data?.['FLUXO_CAIXA']) ? data['FLUXO_CAIXA'] : [];
      const linkedCash = fluxoList.filter(m => m && ['SAÍDA', 'SAIDA', 'PAGAMENTO'].includes(String(m.tipo || '').toUpperCase()) && targetId && (m.contaPagarId === targetId || m.billId === targetId));
      const nowL = new Date();
      const todayIsoL = `${nowL.getFullYear()}-${String(nowL.getMonth() + 1).padStart(2, '0')}-${String(nowL.getDate()).padStart(2, '0')}`;
      const payDateRaw = newRow?.DATA_PAGAMENTO || todayIsoL;
      const isoPay = /^\d{4}-\d{2}-\d{2}/.test(payDateRaw) ? payDateRaw.slice(0, 10) : (/^\d{2}\/\d{2}\/\d{4}$/.test(payDateRaw) ? payDateRaw.split('/').reverse().join('-') : todayIsoL);
      const brPay = isoPay.split('-').reverse().join('/');

      if (!wasPaid && isPaid && linkedCash.length === 0) {
        await handleAddRow('FLUXO_CAIXA', {
          id: `mov_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
          contaPagarId: targetId,
          billId: targetId,
          tipo: 'SAÍDA',
          dataHora: `${isoPay}T${nowL.toTimeString().slice(0, 8)}`,
          timestamp: Date.now(),
          data: brPay,
          DATA: brPay,
          unidade: newRow?.CIDADE || newRow?.LOJA || currentUser?.city || 'Cajati',
          operador: currentUser?.username || 'Sistema',
          valor: valNum,
          formaPagamento: newRow?.MEIO_PAGAMENTO || newRow?.FORMA_PAGAMENTO || 'DINHEIRO',
          motivo: `Pagamento Despesa - ${newRow?.FORNECEDOR || 'Fornecedor'}`,
          detalhes: newRow?.DESCRICAO || 'Pagamento de Despesa'
        }).catch(() => {});
      } else if (wasPaid && !isPaid && linkedCash.length > 0) {
        for (const m of linkedCash) {
          await handleDeleteRow('FLUXO_CAIXA', m).catch(() => {});
        }
      }
    }
    return res;
  };

  const handleRowUpdate = async (sheetName, oldRow, newRow) => {
    const effectiveSheet = sheetName === 'CAD_CLIENTES' ? 'CLIENTES_CADASTRADOS' : sheetName;
    const baseCleanNewRow = effectiveSheet === 'CLIENTES_CADASTRADOS'
      ? stripEphemeralClientFields(newRow)
      : newRow;
    const syncedNewRow = syncRowAliases(baseCleanNewRow, effectiveSheet, oldRow);
    const oldKey = getItemKey(oldRow);
    const rowId = oldRow?.id || syncedNewRow?.id || oldRow?.['id'] || syncedNewRow?.['id'] || (oldKey ? `row_${oldKey.replace(/[^a-zA-Z0-9_-]/g, '_')}` : `row_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const mergedNewRow = {
      ...syncedNewRow,
      id: rowId,
      createdAt: syncedNewRow?.createdAt || oldRow?.createdAt || oldRow?.updatedAt || nowIso,
      updatedAt: nowIso,
      _updatedAtMs: nowMs
    };

    // 🛡️ Proteção prévia contra documentos acima do limite seguro de 1 MB do Firestore (antes de mutar estado local)
    const payloadBytes = estimateFirestoreDocBytes(mergedNewRow);
    if (payloadBytes > FIRESTORE_SAFE_DOC_BYTES) {
      const kb = Math.round(payloadBytes / 1024);
      const errMsg = `O cadastro excedeu o limite máximo do banco de dados (${kb} KB / máx. 950 KB) devido aos anexos. Remova ou substitua por arquivos menores e tente novamente.`;
      console.error('[handleRowUpdate] Payload acima do limite Firestore:', errMsg);
      return { ok: false, synced: false, queued: false, error: errMsg, code: 'payload-too-large' };
    }

    const isSalesSheet = ['Registro_Vendas', 'BD MARKETING', 'VENDAS'].includes(effectiveSheet);

    setData(prev => {
      if (!prev) return prev;
      const targetSheets = isSalesSheet 
        ? ['Registro_Vendas', 'BD MARKETING', 'VENDAS'].filter(s => Array.isArray(prev[s]))
        : (prev[effectiveSheet] ? [effectiveSheet] : []);

      if (targetSheets.length === 0) return prev;

      const nextData = { ...prev };
      targetSheets.forEach(s => {
        nextData[s] = prev[s].map(r => {
          const isMatch = r === oldRow ||
            (rowId && (r?.id === rowId || r?.['_id'] === rowId)) ||
            (oldKey && getItemKey(r) === oldKey);
          return isMatch ? mergedNewRow : r;
        });
        saveCollectionToIndexedDb(s, nextData[s]).catch(() => {});
      });
      return nextData;
    });

    if (isConfigured) {
      try {
        const saveRes = await saveDocument(effectiveSheet, mergedNewRow, mergedNewRow.id, { returnStatus: true });
        if (isSalesSheet) {
          const otherSales = ['Registro_Vendas', 'BD MARKETING'].filter(s => s !== effectiveSheet && data?.[s]);
          for (const s of otherSales) {
            await saveDocument(s, mergedNewRow, mergedNewRow.id).catch(() => {});
          }
        }
        return saveRes || { ok: true, id: mergedNewRow.id, synced: true, queued: false };
      } catch (err) {
        console.error("Erro ao salvar no banco de dados (Firebase):", err);
        return { ok: false, id: mergedNewRow.id, synced: false, queued: false, error: err?.message || String(err) };
      }
    }
    return { ok: true, id: mergedNewRow.id, synced: false, queued: false };
  };

  const handleAddRow = async (sheetName, newRow) => {
    const effectiveSheet = sheetName === 'CAD_CLIENTES' ? 'CLIENTES_CADASTRADOS' : sheetName;
    const isSalesSheet = ['Registro_Vendas', 'BD MARKETING', 'VENDAS'].includes(effectiveSheet);
    if (isSalesSheet && (String(newRow?.tipo || newRow?.TIPO || newRow?.TIPO_REGISTRO || '').toUpperCase() === 'RECEBIMENTO' || newRow?.isInstallmentReceipt)) {
      console.warn('🛡️ Bloqueio Contábil: Recibos de boleto pertencem ao FLUXO_CAIXA e CONTAS_RECEBER, jamais a Registro_Vendas.');
      return { ok: false, synced: false, queued: false, error: 'Bloqueio contábil: recibo não pertence a vendas.' };
    }

    const baseCleanRow = effectiveSheet === 'CLIENTES_CADASTRADOS'
      ? stripEphemeralClientFields(newRow)
      : newRow;
    const syncedRow = syncRowAliases(baseCleanRow, effectiveSheet);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const rowWithId = {
      ...syncedRow,
      id: syncedRow.id || `row_${nowMs}_${Math.random().toString(36).substr(2, 6)}`,
      createdAt: syncedRow.createdAt || nowIso,
      updatedAt: nowIso,
      _updatedAtMs: nowMs
    };

    // 🛡️ Proteção prévia contra documentos acima do limite seguro de 1 MB do Firestore
    const payloadBytes = estimateFirestoreDocBytes(rowWithId);
    if (payloadBytes > FIRESTORE_SAFE_DOC_BYTES) {
      const kb = Math.round(payloadBytes / 1024);
      const errMsg = `O cadastro excedeu o limite máximo do banco de dados (${kb} KB / máx. 950 KB) devido aos anexos. Remova ou substitua por arquivos menores e tente novamente.`;
      console.error('[handleAddRow] Payload acima do limite Firestore:', errMsg);
      return { ok: false, id: rowWithId.id, synced: false, queued: false, error: errMsg, code: 'payload-too-large' };
    }

    // 1. Atualização Imediata em Memória Local e Cache Mestre IndexedDB (com dedup por id)
    setData(prev => {
      const currentList = Array.isArray(prev?.[effectiveSheet]) ? prev[effectiveSheet] : [];
      const existsIdx = currentList.findIndex(r => r && (r.id === rowWithId.id || r._id === rowWithId.id));
      const updatedList = existsIdx >= 0
        ? currentList.map((r, i) => (i === existsIdx ? rowWithId : r))
        : [...currentList, rowWithId];
      const nextData = {
        ...prev,
        [effectiveSheet]: updatedList
      };
      saveCollectionToIndexedDb(effectiveSheet, nextData[effectiveSheet]).catch(() => {});
      return nextData;
    });

    // 2. Persistência na Nuvem (Firebase) com retorno real de status
    if (isConfigured) {
      try {
        const saveRes = await saveDocument(effectiveSheet, rowWithId, rowWithId.id, { returnStatus: true });
        return saveRes || { ok: true, id: rowWithId.id, synced: true, queued: false };
      } catch (err) {
        console.warn("Aviso ao salvar no Firestore (mantido localmente):", err);
        return { ok: false, id: rowWithId.id, synced: false, queued: false, error: err?.message || String(err) };
      }
    }
    return { ok: true, id: rowWithId.id, synced: false, queued: false };
  };

  const handleAddBatch = async (sheetName, newRows = []) => {
    if (!Array.isArray(newRows) || newRows.length === 0) return;
    const effectiveSheet = sheetName === 'CAD_CLIENTES' ? 'CLIENTES_CADASTRADOS' : sheetName;
    const isSalesSheet = ['Registro_Vendas', 'BD MARKETING', 'VENDAS'].includes(effectiveSheet);
    const validRows = isSalesSheet
      ? newRows.filter(r => (String(r?.tipo || r?.TIPO || r?.TIPO_REGISTRO || '').toUpperCase() !== 'RECEBIMENTO' && !r?.isInstallmentReceipt))
      : newRows;
    if (validRows.length === 0) return;

    const rowsWithId = validRows.map((r, idx) => {
      const synced = syncRowAliases(r, effectiveSheet);
      return {
        ...synced,
        id: synced.id || `row_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 6)}`
      };
    });

    // 1. Atualização Imediata em Memória Local e Cache Mestre IndexedDB
    setData(prev => {
      const nextData = {
        ...prev,
        [effectiveSheet]: [...(prev[effectiveSheet] || []), ...rowsWithId]
      };
      saveCollectionToIndexedDb(effectiveSheet, nextData[effectiveSheet]).catch(() => {});
      return nextData;
    });

    // 2. Persistência em Lote na Nuvem (Firebase)
    if (isConfigured) {
      try {
        await saveBatch(rowsWithId.map(r => ({
          collectionName: effectiveSheet,
          dataObj: r,
          customId: r.id
        })));
      } catch (err) {
        console.warn("Aviso ao salvar lote no Firestore (mantido localmente):", err);
      }
    }
  };

  const handleDeleteRow = async (sheetName, rowToDelete) => {
    if (!rowToDelete) return;
    const effectiveSheet = sheetName === 'CAD_CLIENTES' ? 'CLIENTES_CADASTRADOS' : sheetName;
    const delKey = getItemKey(rowToDelete);
    addDeletedKey(delKey);

    const isSalesSheet = ['Registro_Vendas', 'BD MARKETING', 'VENDAS'].includes(effectiveSheet);

    // 1. Atualiza imediatamente o estado local em memória e IndexedDB
    setData(prev => {
      if (!prev) return prev;
      const targetSheets = isSalesSheet 
        ? ['Registro_Vendas', 'BD MARKETING', 'VENDAS'].filter(s => Array.isArray(prev[s]))
        : (prev[effectiveSheet] ? [effectiveSheet] : []);

      if (targetSheets.length === 0) return prev;

      const nextData = { ...prev };
      targetSheets.forEach(s => {
        nextData[s] = prev[s].filter(r => {
          if (r === rowToDelete) return false;
          if (rowToDelete.id && r.id && r.id === rowToDelete.id) return false;
          const rKey = getItemKey(r);
          return rKey !== delKey;
        });
        saveCollectionToIndexedDb(s, nextData[s]).catch(() => {});
      });
      return nextData;
    });

    // 2. Se o Firebase estiver configurado, remove o documento do Firestore
    if (isConfigured && rowToDelete.id) {
      try {
        await deleteDocument(effectiveSheet, rowToDelete.id);
        if (isSalesSheet) {
          const otherSales = ['Registro_Vendas', 'BD MARKETING'].filter(s => s !== effectiveSheet);
          for (const s of otherSales) {
            await deleteDocument(s, rowToDelete.id).catch(() => {});
          }
        }
      } catch (err) {
        console.warn("Erro ao deletar no Firestore:", err);
      }
    }
  };

  const handleDownload = () => {
    if (!data) return;
    const wb = XLSX.utils.book_new();
    Object.keys(data).forEach(sheetName => {
      const ws = XLSX.utils.json_to_sheet(data[sheetName]);
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
    });
    XLSX.writeFile(wb, "YASMIN_OTICA_ATUALIZADO.xlsx");
  };

  const handleForceResyncOS = async () => {
    if (!isConfigured) return { ok: false, error: 'not_configured' };
    const targetCols = ['CLIENTES_CADASTRADOS', 'Registro_Vendas', 'CONTAS_RECEBER', 'FLUXO_CAIXA', 'VOUCHERS'];
    const res = await forceResyncCollections(targetCols, (updatedSlice) => {
      if (updatedSlice && typeof updatedSlice === 'object') {
        setData(prev => ({ ...prev, ...updatedSlice }));
      }
    });
    if (res?.ok && res?.syncedData && Object.keys(res.syncedData).length > 0) {
      setData(prev => ({ ...prev, ...res.syncedData }));
    }
    return res;
  };

  const handleClearFinancialAndOSHistory = async () => {
    const confirmation = window.prompt(
      "⚠️ ZERAR TODO O FINANCEIRO E BASE DE OS:\n\n" +
      "Isso irá apagar permanentemente:\n" +
      "• Todas as Ordens de Serviço (OS) e Vendas registradas\n" +
      "• Todas as Contas a Receber (boletos, mensalidades)\n" +
      "• Todas as Contas a Pagar\n" +
      "• Todo o Fluxo de Caixa (fechamentos, sangrias, suprimentos)\n" +
      "• Zerará o saldo devedor dos clientes mantendo cadastros e receitas\n\n" +
      "Digite 'RESET' em letras maiúsculas para confirmar:"
    );

    if (confirmation !== "RESET") {
      alert("Ação cancelada pelo usuário.");
      return;
    }

    try {
      setIsInitialLoading(true);

      // 1. Limpar coleções no Firestore
      if (isConfigured && db) {
        const { collection, getDocs, deleteDoc, doc, updateDoc } = await import("firebase/firestore");
        const cols = ["Registro_Vendas", "CONTAS_RECEBER", "CONTAS_PAGAR", "FLUXO_CAIXA"];
        for (const c of cols) {
          const snap = await getDocs(collection(db, c));
          for (const d of snap.docs) {
            await deleteDoc(doc(db, c, d.id));
          }
        }

        // Resetar débitos de clientes
        const clientSnap = await getDocs(collection(db, "CLIENTES_CADASTRADOS"));
        for (const d of clientSnap.docs) {
          const cData = d.data();
          if (cData["Valor Devido"] !== "0,00" || cData["Status de Pagamento"] !== "Em dia") {
            await updateDoc(doc(db, "CLIENTES_CADASTRADOS", d.id), {
              "Valor Devido": "0,00",
              "Status de Pagamento": "Em dia"
            });
          }
        }
      }

      // 2. Atualizar estado local em memória
      setData(prev => {
        const updatedClients = (prev['CLIENTES_CADASTRADOS'] || []).map(c => ({
          ...c,
          'Valor Devido': '0,00',
          'Status de Pagamento': 'Em dia'
        }));

        return {
          ...prev,
          'Registro_Vendas': [],
          'BD MARKETING': [],
          'CONTAS_RECEBER': [],
          'CONTAS_PAGAR': [],
          'FLUXO_CAIXA': [],
          'CLIENTES_CADASTRADOS': updatedClients
        };
      });

      // 3. Limpar chaves locais
      localStorage.setItem('YASMIN_FINANCIAL_AND_OS_CLEARED', 'true');
      localStorage.setItem('YASMIN_FINANCIAL_AND_OS_CLEARED_AT', String(Date.now()));
      localStorage.removeItem('yasmin_cash_registers');
      localStorage.removeItem('yasmin_cash_history');
      localStorage.removeItem('YASMIN_FLUXO_CAIXA');

      alert("✅ Histórico financeiro e base de OS zerados com sucesso! O sistema está pronto e limpo para produção.");
    } catch (err) {
      console.error("Erro ao resetar histórico financeiro:", err);
      alert("Ocorreu um erro ao resetar: " + err.message);
    } finally {
      setIsInitialLoading(false);
    }
  };

  // 🛡️ Unificação e Consolidação Blindada das Vendas (Registro_Vendas + BD MARKETING + VENDAS)
  // Quando a mesma OS/id existir em mais de uma coleção, vence sempre o registro com edição/atualização mais recente!
  const unifiedSalesData = useMemo(() => {
    const list1 = Array.isArray(data?.['Registro_Vendas']) ? data['Registro_Vendas'] : [];
    const list2 = Array.isArray(data?.['BD MARKETING']) ? data['BD MARKETING'] : [];
    const list3 = Array.isArray(data?.['VENDAS']) ? data['VENDAS'] : [];
    if (list1.length === 0 && list2.length === 0 && list3.length === 0) return [];

    const getFreshnessMs = (item) => {
      if (!item || typeof item !== 'object') return 0;
      const ms = Number(item._updatedAtMs || 0);
      if (ms > 0) return ms;
      const candidates = [item.DATA_EDICAO, item.DATA_ULTIMA_EDICAO, item.updatedAt, item.updated_at];
      for (const c of candidates) {
        if (!c) continue;
        const parsed = Date.parse(c);
        if (!isNaN(parsed) && parsed > 0) return parsed;
      }
      return 0;
    };

    const indexByKey = new Map();
    const result = [];
    [...list1, ...list2, ...list3].forEach(item => {
      if (!item || typeof item !== 'object') return;

      // 🛡️ Ignorar recebimentos de mensalidades e parcelas para manter o histórico de vendas estritamente limpo
      const prod = String(item['PRODUTO'] || item['SERVIÇO'] || item['Produto'] || '').toLowerCase();
      const tipo = String(item.tipo || item.TIPO || '').toUpperCase();
      if (
        tipo === 'RECEBIMENTO' ||
        item.isInstallmentReceipt === true ||
        item.isInstallment === true ||
        /recebimento\s+de\s+mensalidade|quitação\s+de\s+parcela|mensalidade\s+de\s+carnê/i.test(prod)
      ) {
        return;
      }
      const rawOSIdentifier = String(
        item['OS DA VENDA'] ||
        item['OS da VENDA'] ||
        item['OS da COMPRA'] ||
        item['Nº DA OS'] ||
        item['Num OS'] ||
        item.OS ||
        item.os ||
        item.numeroOS ||
        item.osNumber ||
        item.osNumero ||
        item.VENDA_OS ||
        ''
      ).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      const rawUnitIdentifier = String(item.UNIDADE || item.unidade || item.LOJA || item.selectedCity || item.CIDADE || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      const isMultiItem = Boolean(item.isMultiOS || item.isSecondaryOS || (Array.isArray(item.allLinkedOS) && item.allLinkedOS.length > 1));
      const osKey = rawOSIdentifier
        ? (isMultiItem && item.id ? `id_${String(item.id).replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}` : `os_${rawOSIdentifier}_${rawUnitIdentifier}`)
        : String(item.id || item._id || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

      if (osKey && indexByKey.has(osKey)) {
        const existingIdx = indexByKey.get(osKey);
        if (getFreshnessMs(item) > getFreshnessMs(result[existingIdx])) {
          result[existingIdx] = item;
        }
        return;
      }
      if (osKey) indexByKey.set(osKey, result.length);
      result.push(item);
    });
    return result;
  }, [data]);

  const sanitizedDashboardData = useMemo(() => {
    if (!data) return data;
    const clean = {};
    const sensitive = ['USUARIOS', 'usuarios', 'users', 'Users', 'DELETED_ITEMS', 'senhas', 'passwords', 'credenciais'];
    Object.keys(data).forEach(key => {
      const kLower = key.toLowerCase().trim();
      if (!sensitive.includes(key) && !kLower.includes('usuario') && !kLower.includes('user') && !kLower.includes('senha') && !kLower.includes('pass')) {
        clean[key] = data[key];
      }
    });
    // Garantir que as abas e componentes recebam a lista de vendas completa e unificada
    if (unifiedSalesData.length > 0) {
      clean['Registro_Vendas'] = unifiedSalesData;
      clean['BD MARKETING'] = unifiedSalesData;
    }
    return clean;
  }, [data, unifiedSalesData]);

  useEffect(() => {
    if (view === 'loading' && data) {
      if (currentUser?.role === 'vendedor') {
        setView('pos');
      } else {
        setView('dashboard');
      }
    }
  }, [view, data, currentUser]);

  // ─── TELA DE CARREGAMENTO INICIAL / SPLASH SCREEN ─────────────
  if (isInitialLoading) {
    return <LoadingScreen />;
  }

  // ─── SETUP FIREBASE ────────────────────────────────────────────
  if (!isConfigured) {
    return <FirebaseSetupScreen />;
  }

  // ─── LOGIN ───────────────────────────────────────────────────
  if (view === 'login') {
    return (
      <Login 
        users={users}
        onLogin={(user) => {
          setCurrentUser(user);
          setView(user.role === 'vendedor' ? 'pos' : 'dashboard');
        }}
        onRegister={async (newUser) => {
          const cleanUser = String(newUser.username || '').toLowerCase().trim();
          const userDoc = {
            ...newUser,
            id: cleanUser,
            username: cleanUser,
            updatedAt: newUser.updatedAt || new Date().toISOString()
          };
          setUsers(prev => {
            const next = [...(prev || []).filter(u => u.username?.toLowerCase().trim() !== cleanUser), userDoc];
            try {
              localStorage.setItem('users', JSON.stringify(next));
            } catch (err) {
              console.warn('Erro ao salvar usuário no localStorage:', err);
            }
            return next;
          });
          if (isConfigured) {
            try {
              await saveDocument('USUARIOS', userDoc, cleanUser);
            } catch (err) {
              console.warn('Erro ao persistir novo cadastro no Firestore:', err);
            }
          }
        }}
        onUpgradeUserPassword={handleUpdateUserPassword}
        onUpdateUsers={setUsers}
      />
    );
  }

  // ─── LOADING ───────────────────────────────────────────────────
  if (view === 'loading') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-6">
        <div className="relative">
          <div className="absolute inset-0 bg-sky-500/20 blur-[60px] rounded-full animate-pulse" />
          <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 2, ease: 'linear' }}
            className="relative z-10 w-20 h-20 border-4 border-sky-500/20 border-t-sky-500 rounded-full flex items-center justify-center">
            <Eye size={28} className="text-sky-400" />
          </motion.div>
        </div>
        <p className="text-slate-400 font-black uppercase tracking-widest text-xs">Carregando dados da Yasmin Ótica...</p>
      </div>
    );
  }

  // ─── SYNCING ───────────────────────────────────────────────────
  if (view === 'syncing') {
    return (
      <div className="container min-h-screen pt-20">
        <DataSync rawData={data} onSyncComplete={handleSyncComplete} />
      </div>
    );
  }

  // ─── ADMIN (PROTEGIDO POR RBAC) ──────────────────────────────
  if (view === 'admin') {
    if (!['admin', 'administrativo'].includes(currentUser?.role)) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-slate-950">
          <div className="bg-rose-500/10 border border-rose-500/30 text-rose-400 p-8 rounded-2xl max-w-md shadow-2xl backdrop-blur-xl">
            <AlertTriangle size={40} className="mx-auto mb-4 text-rose-400 animate-pulse" />
            <h2 className="text-base font-black uppercase tracking-wider mb-2 text-white">Acesso Negado (403)</h2>
            <p className="text-xs text-slate-300 mb-6 leading-relaxed">
              Você não possui privilégios de administrador para visualizar o gerenciador de usuários e configurações.
            </p>
            <button 
              onClick={() => setView(currentUser?.role === 'vendedor' ? 'pos' : 'dashboard')} 
              className="w-full py-3 bg-rose-500 hover:bg-rose-600 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-rose-500/25"
            >
              Voltar à Área Autorizada
            </button>
          </div>
        </div>
      );
    }
    return (
      <AdminUsers 
        users={users} 
        setUsers={setUsers} 
        onBack={() => setView('dashboard')}
        data={data}
        onDataLoaded={handleDataLoaded}
        onDownloadExcel={handleDownload}
        onClearFinancialAndOS={handleClearFinancialAndOSHistory}
      />
    );
  }

  // ─── DASHBOARD ─────────────────────────────────────────────────
  return (
    <div className="min-h-screen">
      {/* Navbar estática no topo com design moderno SaaS e suporte completo a mobile e tablet */}
      <nav className="relative z-40 border-b border-white/10 bg-slate-950/95 shadow-2xl">
        <div className="max-w-[1550px] mx-auto px-2 sm:px-4 lg:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-1.5 sm:gap-3">
          
          {/* Lado Esquerdo: Botão Hamburguer + Logo + Título + Badge de Loja + Status Conexão */}
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
            {/* Botão Hamburguer do Menu Lateral */}
            <button
              type="button"
              onClick={() => setIsDrawerOpen(true)}
              className="flex items-center gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl bg-white/5 hover:bg-white/10 text-white border border-white/10 transition-all shadow-sm active:scale-95 group shrink-0"
              title="Abrir Menu Lateral (ESC fecha)"
            >
              <Menu size={18} className="text-sky-400 group-hover:rotate-12 transition-transform sm:w-5 sm:h-5" />
              <span className="text-xs font-black uppercase tracking-wider hidden md:inline">Menu</span>
            </button>

            {/* Logo */}
            <div 
              onClick={() => setIsDrawerOpen(true)}
              className="h-8 sm:h-10 md:h-11 px-1.5 sm:px-2.5 md:px-3 bg-white rounded-xl sm:rounded-2xl flex items-center justify-center shadow-lg shadow-black/40 border border-white/40 ring-1 ring-white/10 transition-transform hover:scale-105 cursor-pointer shrink-0"
              title="Clique para abrir o Menu"
            >
              <img src="/logo-yasmin.png" alt="Yasmin Ótica" className="h-4 sm:h-6 md:h-7 w-auto object-contain" />
            </div>

            {/* Título do Aplicativo (visível em todos os tamanhos) */}
            <div className="flex flex-col justify-center min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="text-xs sm:text-base font-black tracking-tight text-white uppercase truncate">
                  Yasmin <span className="text-transparent bg-clip-text bg-gradient-to-r from-sky-400 to-indigo-400">Ótica</span>
                </span>
                <span className="hidden sm:inline-block text-[10px] font-black uppercase tracking-wider text-slate-400 bg-white/5 border border-white/10 px-2 py-0.5 rounded-full">
                  v1.6
                </span>
              </div>
              {/* Status Conectado ou Offline */}
              {isOnline ? (
                <span className="hidden sm:flex items-center gap-1.5 text-[9px] font-bold text-emerald-400 uppercase tracking-widest mt-0.5">
                  <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse" /> Conectado
                </span>
              ) : (
                <span className="flex items-center gap-1 text-[8px] sm:text-[9px] font-black text-amber-400 uppercase tracking-widest mt-0.5 bg-amber-500/10 px-1.5 sm:px-2 py-0.5 rounded-full border border-amber-500/30">
                  <WifiOff size={10} className="text-amber-400 animate-pulse" /> Offline
                </span>
              )}
            </div>

            {/* Store Badge (Unidade / Filial) */}
            <div 
              className="flex items-center gap-1 px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-lg sm:rounded-xl bg-white/[0.04] border border-white/10 text-emerald-400 text-[9px] sm:text-xs font-bold uppercase tracking-wider shrink-0"
              title={`Loja: ${currentUser?.city || 'Todas as Lojas'}`}
            >
              <Building size={11} className="text-emerald-400 shrink-0" />
              <span className="truncate max-w-[60px] sm:max-w-[80px] md:max-w-none">{currentUser?.city || 'Todas as Lojas'}</span>
            </div>
          </div>

          {/* Centro: Indicador Visual do Módulo Ativo */}
          <div className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-white/[0.04] border border-white/5 shrink-0">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Módulo:</span>
            {view === 'pos' && (
              <span className="text-xs font-black text-emerald-400 flex items-center gap-1.5">
                <ShoppingCart size={13} /> Caixa (PDV)
              </span>
            )}
            {view === 'clients' && (
              <span className="text-xs font-black text-fuchsia-400 flex items-center gap-1.5">
                <Users size={13} /> Clientes &amp; Receitas
              </span>
            )}
            {view === 'dashboard' && (
              <span className="text-xs font-black text-sky-400 flex items-center gap-1.5">
                <Eye size={13} /> Dashboard Geral
              </span>
            )}
            {view === 'erp' && (
              <span className="text-xs font-black text-indigo-400 flex items-center gap-1.5">
                <Package size={13} /> ERP Ótica &amp; Estoque
              </span>
            )}
            {view === 'os-management' && (
              <span className="text-xs font-black text-pink-400 flex items-center gap-1.5">
                <ClipboardList size={13} /> Gestão de OS
              </span>
            )}
            {view === 'admin' && (
              <span className="text-xs font-black text-amber-400 flex items-center gap-1.5">
                <UserCog size={13} /> Administração
              </span>
            )}
            {view === 'historico-legado' && (
              <span className="text-xs font-black text-pink-400 flex items-center gap-1.5">
                <Sparkles size={13} /> Dashboard Marketing
              </span>
            )}
          </div>

          {/* Lado Direito: Ações Rápidas + Avatar do Usuário + Sair */}
          <div className="flex items-center gap-1 sm:gap-2 md:gap-2.5 shrink-0">
            {/* Quick Action: Dashboard Marketing */}
            {view !== 'historico-legado' && (
              <button
                onClick={() => setView('historico-legado')}
                className="hidden lg:flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-black bg-pink-500/15 hover:bg-pink-500/25 text-pink-400 border border-pink-500/30 transition-all shadow-sm active:scale-95"
                title="Acessar Dashboard Marketing (Vendas, Vouchers e Pós-Venda)"
              >
                <Sparkles size={14} />
                <span>Dashboard Marketing</span>
              </button>
            )}

            {/* Quick Action: Caixa (PDV) */}
            {view !== 'pos' && (
              <button
                onClick={() => setView('pos')}
                className="hidden md:flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-black bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 transition-all shadow-sm active:scale-95"
                title="Acessar Caixa (PDV)"
              >
                <ShoppingCart size={14} />
                <span className="hidden lg:inline">Caixa</span>
              </button>
            )}

            {/* Quick Action: Clientes */}
            {view === 'pos' && (
              <button
                onClick={() => {
                  setClientInitialTab('todos');
                  setView('clients');
                }}
                className="hidden md:flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-black bg-fuchsia-500/15 hover:bg-fuchsia-500/25 text-fuchsia-400 border border-fuchsia-500/30 transition-all shadow-sm active:scale-95"
                title="Acessar Clientes"
              >
                <Users size={14} />
                <span className="hidden lg:inline">Clientes</span>
              </button>
            )}

            {/* Quick Action: Gestão de OS */}
            {view !== 'os-management' && (
              <button
                onClick={() => setView('os-management')}
                className="hidden md:flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-black bg-pink-500/15 hover:bg-pink-500/25 text-pink-400 border border-pink-500/30 transition-all shadow-sm active:scale-95"
                title="Acessar Gestão de Ordens de Serviço"
              >
                <ClipboardList size={14} />
                <span className="hidden lg:inline">Gestão de OS</span>
              </button>
            )}

            {/* Botão de Transmissão ao Vivo (Visível somente para Administrador / Carla) */}
            {canBroadcast && (
              <button
                type="button"
                onClick={() => setIsAdminBroadcastOpen(true)}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-black bg-gradient-to-r from-purple-600 via-pink-600 to-rose-600 hover:from-purple-500 hover:to-pink-500 text-white border border-purple-400/40 transition-all shadow-md shadow-purple-600/30 active:scale-95 shrink-0 cursor-pointer"
                title="Transmitir comunicado ao vivo que aparece no meio da tela de todos"
              >
                <Megaphone size={14} className="animate-pulse shrink-0" />
                <span className="hidden md:inline">Transmitir Aviso</span>
              </button>
            )}

            {/* Mural de Avisos da Diretoria (Para todos os usuários) */}
            <button
              type="button"
              onClick={() => setIsBroadcastHistoryOpen(true)}
              className="relative p-1.5 sm:p-2 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 rounded-xl transition-all shadow-sm active:scale-95 shrink-0 cursor-pointer"
              title="Mural de Avisos da Diretoria"
            >
              <Bell size={15} className="sm:w-4 sm:h-4" />
              {unreadBroadcastCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center animate-bounce shadow">
                  {unreadBroadcastCount}
                </span>
              )}
            </button>

            {/* Chip do Usuário Logado (abre o menu lateral) */}
            <button
              onClick={() => setIsDrawerOpen(true)}
              className="flex items-center gap-1.5 sm:gap-2 px-1.5 sm:px-3 py-1 sm:py-1.5 rounded-xl sm:rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 transition-all text-left group shrink-0"
              title="Abrir Menu e Perfil"
            >
              <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg sm:rounded-xl bg-gradient-to-tr from-sky-500 to-indigo-500 flex items-center justify-center text-white font-black text-[10px] sm:text-[11px] shadow-sm">
                {String(currentUser?.username || 'U').substring(0, 1).toUpperCase()}
              </div>
              <div className="hidden sm:block text-left pr-1">
                <p className="text-xs font-black text-white leading-tight truncate max-w-[85px] md:max-w-[100px]">
                  {currentUser?.username || 'Usuário'}
                </p>
                <p className="text-[9px] text-slate-400 uppercase font-bold leading-none">
                  {currentUser?.role === 'vendedor' ? 'Vendedor' : 'Admin'}
                </p>
              </div>
            </button>

            {/* Botão Rápido Alterar Minha Senha */}
            <button
              onClick={() => setIsChangePasswordOpen(true)}
              className="p-1.5 sm:p-2.5 bg-white/5 hover:bg-white/10 text-slate-400 hover:text-sky-400 border border-white/10 rounded-xl transition-all shadow-sm active:scale-95 shrink-0"
              title="Alterar Minha Senha de Acesso"
            >
              <KeyRound size={15} className="sm:w-4 sm:h-4" />
            </button>

            {/* Botão Sair */}
            <button
              onClick={handleLogout}
              className="p-1.5 sm:p-2.5 bg-rose-500/10 hover:bg-rose-500 hover:text-white text-rose-400 border border-rose-500/20 hover:border-rose-500 rounded-xl transition-all shadow-sm active:scale-95 shrink-0"
              title="Sair do Sistema"
            >
              <LogOut size={15} className="sm:w-4 sm:h-4" />
            </button>
          </div>
        </div>
      </nav>

      {/* 📶 BANNER VISUAL DE CONTINGÊNCIA OFFLINE & SINCRONIZAÇÃO EM TEMPO REAL */}
      {!isOnline ? (
        <div className="bg-gradient-to-r from-amber-600 via-amber-700 to-amber-800 text-white px-4 py-2.5 shadow-md flex items-center justify-between text-xs font-semibold z-40 animate-in fade-in slide-in-from-top-2 border-b border-amber-500/30">
          <div className="max-w-[1550px] mx-auto w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <span className="p-1.5 bg-black/25 rounded-lg text-amber-200 flex items-center justify-center shrink-0">
                <WifiOff size={16} />
              </span>
              <div>
                <span className="font-black uppercase tracking-wider text-[10px] bg-black/40 px-2 py-0.5 rounded-full mr-2 text-amber-200 border border-amber-400/20">
                  MODO CONTINGÊNCIA ATIVO
                </span>
                <span className="text-amber-50">
                  Sem internet. O sistema continua operando normalmente (Vendas, Caixa, OS e Clientes)! Todos os dados estão protegidos neste computador.
                </span>
              </div>
            </div>
            {offlinePendingCount > 0 && (
              <span className="font-mono font-bold bg-white text-amber-950 px-2.5 py-1 rounded-full text-[11px] shrink-0 shadow-sm flex items-center gap-1.5 self-start sm:self-auto">
                <span className="w-2 h-2 rounded-full bg-amber-600 animate-ping" />
                {offlinePendingCount} alteraç{offlinePendingCount > 1 ? 'ões pendentes' : 'ão pendente'} de envio
              </span>
            )}
          </div>
        </div>
      ) : offlinePendingCount > 0 ? (
        <div className="bg-gradient-to-r from-sky-700 via-indigo-700 to-blue-800 text-white px-4 py-2.5 shadow-md flex items-center justify-between text-xs font-semibold z-40 animate-in fade-in slide-in-from-top-2 border-b border-sky-500/30">
          <div className="max-w-[1550px] mx-auto w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <span className="p-1.5 bg-black/25 rounded-lg text-sky-200 flex items-center justify-center shrink-0">
                <RefreshCw size={16} className="animate-spin" />
              </span>
              <div>
                <span className="font-black uppercase tracking-wider text-[10px] bg-black/40 px-2 py-0.5 rounded-full mr-2 text-sky-200 border border-sky-400/20">
                  SINCRONIZANDO EM TEMPO REAL
                </span>
                <span className="text-sky-50">
                  Conexão restabelecida! Enviando alterações acumuladas da contingência para o Firestore em nuvem...
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button 
                type="button"
                onClick={() => processOfflineQueue()}
                className="px-2.5 py-1 bg-white/20 hover:bg-white/30 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer"
                title="Sincronizar agora"
              >
                <RefreshCw size={12} />
                Sincronizar Agora
              </button>
              <span className="font-mono font-bold bg-white text-sky-950 px-2.5 py-1 rounded-full text-[11px] shrink-0 shadow-sm flex items-center gap-1.5 self-start sm:self-auto">
                <span className="w-2 h-2 rounded-full bg-sky-600 animate-ping" />
                {offlinePendingCount} alteraç{offlinePendingCount > 1 ? 'ões pendentes' : 'ão pendente'}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* 🛡️ AVISO DISCRETO DE MODO ECONOMIA DO BANCO (CIRCUIT-BREAKER DE COTA) */}
      {quotaSavingNotice && (
        <div className="fixed bottom-6 left-6 z-[99999] bg-slate-900 border border-amber-500/50 text-white px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-3 max-w-md backdrop-blur-xl">
          <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0 text-sm font-black">
            ⚡
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-black text-[11px] uppercase tracking-wider text-amber-400">
              Modo Economia de Leituras Ativo
            </h4>
            <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
              {quotaSavingNotice}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setQuotaSavingNotice(null)}
            className="text-slate-400 hover:text-white text-xs font-bold px-1.5 py-1"
            title="Fechar aviso"
          >
            ✕
          </button>
        </div>
      )}

      {/* ⚡ TOAST FLUTUANTE DE SINCRONIZAÇÃO BEM-SUCEDIDA */}
      {showSyncSuccessToast && (
        <div className="fixed bottom-6 right-6 z-[99999] bg-slate-900 border border-emerald-500/50 text-white px-5 py-3.5 rounded-2xl shadow-2xl flex items-center gap-3.5 animate-in fade-in slide-in-from-bottom-4 backdrop-blur-xl">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <Wifi size={18} />
          </div>
          <div>
            <h4 className="font-black text-xs uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
              <span>Conexão Restabelecida!</span>
            </h4>
            <p className="text-[11px] text-slate-300">
              Todas as operações offline foram sincronizadas com a nuvem com sucesso.
            </p>
          </div>
        </div>
      )}

      {/* Menu Hamburguer Lateral (Navigation Drawer) */}
      <NavigationDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        currentView={view}
        onNavigate={(newView) => {
          if (newView === 'clients') {
            setClientInitialTab('todos');
          }
          setView(newView);
        }}
        currentUser={currentUser}
        onLogout={handleLogout}
        isConfigured={isConfigured}
        onOpenChangePassword={() => setIsChangePasswordOpen(true)}
        onOpenAdminBroadcast={() => setIsAdminBroadcastOpen(true)}
        onOpenBroadcastHistory={() => setIsBroadcastHistoryOpen(true)}
        unreadBroadcastCount={unreadBroadcastCount}
      />

      {/* Modal Universal de Alteração de Senha */}
      <ChangePasswordModal
        isOpen={isChangePasswordOpen}
        onClose={() => setIsChangePasswordOpen(false)}
        currentUser={currentUser}
        onPasswordChanged={handleUpdateUserPassword}
      />


      {/* Conteúdo do Dashboard */}
      <div className="max-w-[1400px] mx-auto px-3 sm:px-6 py-4 sm:py-8">
        <AppErrorBoundary onReset={() => setView(currentUser?.role === 'vendedor' ? 'pos' : 'dashboard')}>
          {view === 'pos' ? (
            <POSRegister
              data={data}
              setData={setData}
              clientsData={data?.['CLIENTES_CADASTRADOS'] || []}
              salesData={unifiedSalesData}
              armacoesData={data?.['CAD_ARMACOES'] || []}
              lentesData={data?.['CAD_LENTES'] || []}
              receberData={data?.['CONTAS_RECEBER'] || []}
              currentUser={currentUser}
              onAddSale={(newSale) => handleAddRow(data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING', newSale)}
              onAddClient={(newClient) => handleAddRow('CLIENTES_CADASTRADOS', newClient)}
              onUpdateRow={handleRowUpdate}
              onDeleteRow={handleDeleteRow}
              onAddRow={handleAddRow}
              onAddBatch={handleAddBatch}
              onNavigateToNewClient={() => {
                setClientInitialTab('novo');
                setView('clients');
              }}
              onNavigateToERP={() => setView('erp')}
              onBack={() => setView(currentUser?.role === 'vendedor' ? 'clients' : 'dashboard')}
            />
          ) : view === 'clients' ? (

            <ClientRegistration 
              currentUser={currentUser}
              data={data}
              initialTab={clientInitialTab}
              clientsData={data?.['CLIENTES_CADASTRADOS'] || []}
              salesData={unifiedSalesData}
              lentesData={data?.['CAD_LENTES'] || []}
              armacoesData={data?.['CAD_ARMACOES'] || []}
              receberData={data?.['CONTAS_RECEBER'] || []}
              onAddClient={(newClient) => handleAddRow('CLIENTES_CADASTRADOS', newClient)}
              onUpdateClient={(updatedClient) => handleRowUpdate('CLIENTES_CADASTRADOS', updatedClient.oldRow, updatedClient.newRow)}
              onDeleteClient={(clientToDelete) => handleDeleteRow('CLIENTES_CADASTRADOS', clientToDelete)}
              onAddSale={(newSale) => handleAddRow(data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING', newSale)}
              onUpdateSale={(oldSale, updatedSale) => handleRowUpdate(data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING', oldSale, updatedSale)}
              onDeleteSale={(saleToDelete) => handleDeleteRow(data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING', saleToDelete)}
              onAddRow={handleAddRow}
              onAddBatch={handleAddBatch}
              onUpdateRow={handleRowUpdate}
              onDeleteRow={handleDeleteRow}
              onBack={() => setView(currentUser?.role === 'vendedor' ? 'pos' : 'dashboard')} 
            />
          ) : view === 'erp' ? (
            <ErpOptica
              data={data}
              currentUser={currentUser}
              clientsData={data?.['CLIENTES_CADASTRADOS'] || []}
              salesData={unifiedSalesData}
              onAddRow={handleAddRow}
              onAddBatch={handleAddBatch}
              onUpdateRow={handleRowUpdate}
              onDeleteRow={handleDeleteRow}
              onClearFinancialAndOS={handleClearFinancialAndOSHistory}
              onBack={() => setView('dashboard')}
            />
          ) : view === 'os-management' ? (
            <OSManagement
              data={data}
              salesData={unifiedSalesData}
              clientsData={data?.['CLIENTES_CADASTRADOS'] || []}
              currentUser={currentUser}
              onAddRow={handleAddRow}
              onAddBatch={handleAddBatch}
              onUpdateRow={handleRowUpdate}
              onDeleteRow={handleDeleteRow}
              onClearFinancialAndOS={handleClearFinancialAndOSHistory}
              onForceResync={handleForceResyncOS}
              onBack={() => setView(currentUser?.role === 'vendedor' ? 'pos' : 'dashboard')}
            />
          ) : view === 'historico-legado' ? (
            <HistoricoLegadoView
              currentUser={currentUser}
              salesData={unifiedSalesData}
              onBack={() => setView(currentUser?.role === 'vendedor' ? 'pos' : 'dashboard')}
            />
          ) : (
            <Dashboard 
              onDataLoaded={handleDataLoaded}
              data={sanitizedDashboardData} 
              isSynced={true} 
              onRowUpdate={handleGlobalFinancialRowUpdate} 
              onAddClick={(sheetName, emptyRow) => setAddingRowData({ sheetName, row: emptyRow })}
              onOpenOSManagement={() => setView('os-management')}
              onOpenPOS={() => setView('pos')}
            />
          )}
        </AppErrorBoundary>
      </div>

      {/* Modal de Detalhes da Busca Global */}
      <RowDetailsModal
        isOpen={!!selectedRow && !editingRowData}
        data={selectedRow}
        onClose={() => setSelectedRow(null)}
        onEditClick={() => {
          setEditingRowData(selectedRow);
          setSelectedRow(null); // Revertendo para fechar o modal de detalhes
        }}
      />

      {/* Modal de Edição Global */}
      <RowEditModal
        isOpen={!!editingRowData}
        onClose={() => setEditingRowData(null)}
        onSave={(updatedRow) => {
          handleGlobalFinancialRowUpdate(editingRowData.sheetName, editingRowData.row, updatedRow);
          setEditingRowData(null); // Fecha o modal após salvar
        }}
        rowData={editingRowData?.row}
        allCols={editingRowData ? Object.keys(editingRowData.row) : []}
        COLUMN_LABELS={COLUMN_LABELS}
        sheetName={editingRowData?.sheetName}
      />

      {/* Modal de Adição Global */}
      <RowEditModal
        isOpen={!!addingRowData}
        mode="add"
        onClose={() => setAddingRowData(null)}
        onSave={(newRow) => {
          handleAddRow(addingRowData.sheetName, newRow);
          setAddingRowData(null);
        }}
        rowData={addingRowData?.row}
        allCols={addingRowData ? Object.keys(addingRowData.row) : []}
        COLUMN_LABELS={COLUMN_LABELS}
        sheetName={addingRowData?.sheetName}
      />

      {/* 🚨 MODAL CENTRAL: Aparece no MEIO DA TELA de todo mundo que estiver logado */}
      {activeCenterBroadcast && (
        <CentralBroadcastAlert
          broadcast={activeCenterBroadcast}
          onDismiss={handleDismissCenterBroadcast}
        />
      )}

      {/* 👑 MODAL DE TRANSMISSÃO: Onde somente o Admin / Carla fala */}
      {isAdminBroadcastOpen && (
        <AdminBroadcastModal
          isOpen={isAdminBroadcastOpen}
          onClose={() => setIsAdminBroadcastOpen(false)}
          currentUser={currentUser}
          onSendBroadcast={handleSendBroadcast}
          broadcastHistory={data?.['COMUNICADOS_SISTEMA'] || []}
          onDeleteBroadcast={handleDeleteBroadcast}
          onRebroadcast={handleRebroadcast}
        />
      )}

      {/* 📜 MURAL DE AVISOS: Consulta de comunicados por qualquer usuário */}
      {isBroadcastHistoryOpen && (
        <BroadcastHistoryModal
          isOpen={isBroadcastHistoryOpen}
          onClose={() => setIsBroadcastHistoryOpen(false)}
          broadcastHistory={data?.['COMUNICADOS_SISTEMA'] || []}
          onOpenAdminBroadcast={() => setIsAdminBroadcastOpen(true)}
          canBroadcast={canBroadcast}
        />
      )}
    </div>
  );
}

export default App;
