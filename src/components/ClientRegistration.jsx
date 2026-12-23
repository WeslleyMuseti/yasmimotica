import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  User, Phone, PhoneCall, Mail, MapPin, Map as MapIcon, Home, Building2, Hash, Compass, 
  CreditCard, CheckCircle, CheckCircle2, ArrowLeft, AtSign, PlusCircle, Users, 
  UserCheck, Download, Eye, Glasses, Tag, AlertTriangle, DollarSign, Calendar, 
  Activity, Sparkles, Layers, ShieldCheck, FileText, Clock, Edit2, Trash2, Save, Check,
  Search, X
} from 'lucide-react';
import DataTable from './DataTable';
import OSGeneratorModal from './OSGeneratorModal';
import PrintableOS from './PrintableOS';
import ClientProfileModal from './ClientProfileModal';
import DocumentAttachmentInput from './DocumentAttachmentInput';
import * as XLSX from 'xlsx';
import { isSameClient } from '../firebaseSync';
import { executeOSCascadeDeletion } from '../osDeletionUtils';
import { resolveOSUnit, normalizeStoreCity, enforceCityOSPrefix, stripOSSubIndex, resolveDistinctResponsible } from '../reparcelamentoUtils';
import {
  buildSanitizedClientUpdate,
  checkClientDuplicate,
  extractClientEditFormValues,
  stripEphemeralClientFields,
  estimateFirestoreDocBytes,
  FIRESTORE_SAFE_DOC_BYTES,
  normalizePersonName,
  normalizeClientCityName,
  formatCpfCnpjInput,
  formatCepInput,
  isValidCpfCnpj
} from '../clientEditUtils';

const parseCurrency = (val) => {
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

const createEmptyClientFormData = (defaultCity = '') => ({
  'Nome Completo': '',
  'Data de Nascimento': '',
  'CPF / CNPJ': '',
  'RG': '',
  'WhatsApp': '',
  'Nome Referência 1': '',
  'Referência 1': '',
  'Parentesco Ref. 1': '',
  'Nome Referência 2': '',
  'Referência 2': '',
  'Parentesco Ref. 2': '',
  'E-mail': '',
  'Instagram': '',
  'Facebook': '',
  'TikTok': '',
  'CEP': '',
  'Rua': '',
  'Número': '',
  'Bairro': '',
  'Cidade': defaultCity ? normalizeClientCityName(defaultCity) : '',
  'Estado': defaultCity ? 'SP' : '',
  'Responsável Nome': '',
  'Responsável Data de Nascimento': '',
  'Responsável CPF': '',
  'Responsável RG': '',
  'Responsável WhatsApp': '',
  'Responsável Nome Referência 1': '',
  'Responsável Referência 1': '',
  'Responsável Parentesco Ref. 1': '',
  'Responsável Nome Referência 2': '',
  'Responsável Referência 2': '',
  'Responsável Parentesco Ref. 2': '',
  'Responsável Instagram': '',
  'Responsável Facebook': '',
  'Responsável TikTok': '',
  'Responsável CEP': '',
  'Responsável Rua': '',
  'Responsável Número': '',
  'Responsável Bairro': '',
  'Responsável Cidade': '',
  'Responsável Estado': '',
  'Foto Documento Cliente': '',
  'Foto Comprovante Residência Cliente': '',
  'Foto Documento Responsável': '',
  'Foto Comprovante Residência Responsável': '',
  'Foto da Receita': '',
  'Marca de Lente': '',
  'Modelo de Armação': '',
  'Status de Pagamento': 'Em dia',
  'Valor Devido': '',
  'Data de Vencimento': '',
  numeroOS: '',
  medico: '',
  dataEntrega: '',
  unidadeOS: '',
  odEsf: '',
  odCil: '',
  odEixo: '',
  odDnp: '',
  odAlt: '',
  oeEsf: '',
  oeCil: '',
  oeEixo: '',
  oeDnp: '',
  oeAlt: '',
  adicao: '',
  valorTotal: '',
  valorEntrada: '',
  restante: '',
  formasPagamento: '',
  observacoes: ''
});

// isValidCpfCnpj e checkClientDuplicate importados de ../clientEditUtils para validação unificada

const ClientRegistration = ({ currentUser, clientsData, salesData = [], lentesData = [], armacoesData = [], receberData = [], data = {}, onAddClient, onUpdateClient, onDeleteClient, onAddSale, onUpdateSale, onDeleteSale, onAddRow, onUpdateRow, onDeleteRow, onBack, initialTab = 'todos' }) => {
  const [activeTab, setActiveTab] = useState(() => initialTab === 'novo' ? 'todos' : initialTab);
  const [osClientData, setOsClientData] = useState(null);
  const [osSaleData, setOsSaleData] = useState(null);
  const [forceNewOSInModal, setForceNewOSInModal] = useState(true);
  const [osDataForPrint, setOsDataForPrint] = useState(null);
  const [profileClientData, setProfileClientData] = useState(null);
  const [isAdding, setIsAdding] = useState(() => initialTab === 'novo');
  const [editingClientData, setEditingClientData] = useState(null);

  const userCity = currentUser?.role === 'vendedor' ? (currentUser.city || currentUser.assignedStore || null) : null;
  const filteredLentes = useMemo(() => {
    if (!userCity) return lentesData;
    return (lentesData || []).filter(l => {
      const u = String(l.UNIDADE || l.CIDADE || l.LOJA || l.Unidade || '').trim().toUpperCase();
      return u && u !== 'CENTRAL' && u.includes(userCity.toUpperCase());
    });
  }, [lentesData, userCity]);

  const filteredArmacoes = useMemo(() => {
    if (!userCity) return armacoesData;
    return (armacoesData || []).filter(a => {
      const u = String(a.UNIDADE || a.CIDADE || a.LOJA || a.Unidade || '').trim().toUpperCase();
      return u && u !== 'CENTRAL' && u.includes(userCity.toUpperCase());
    });
  }, [armacoesData, userCity]);

  const [duplicateNameError, setDuplicateNameError] = useState('');
  const [duplicateCpfError, setDuplicateCpfError] = useState('');
  const [formData, setFormData] = useState(() => createEmptyClientFormData(userCity || ''));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [cpfError, setCpfError] = useState('');
  const [responsavelCpfError, setResponsavelCpfError] = useState('');
  const [respSearchQuery, setRespSearchQuery] = useState('');
  const [isRespSearchOpen, setIsRespSearchOpen] = useState(false);
  const [linkedRespInfo, setLinkedRespInfo] = useState(null);

  // 🛡️ Limpa 100% do estado do formulário (incluindo qualquer `id` anterior) para jamais sobrescrever outro cliente
  const resetClientForm = (defaultCity = userCity || '') => {
    setFormData(createEmptyClientFormData(defaultCity));
    setEditingClientData(null);
    setCpfError('');
    setResponsavelCpfError('');
    setDuplicateNameError('');
    setDuplicateCpfError('');
    setLinkedRespInfo(null);
    setRespSearchQuery('');
    setIsRespSearchOpen(false);
  };

  useEffect(() => {
    if (initialTab === 'novo') {
      resetClientForm(userCity || '');
      setIsAdding(true);
    } else if (initialTab && initialTab !== 'novo') {
      setActiveTab(initialTab);
      setIsAdding(false);
    }
  }, [initialTab]);

  // Lista consolidada de potenciais responsáveis a partir de clientes ou responsáveis já existentes
  const availableResponsibles = useMemo(() => {
    if (!Array.isArray(clientsData)) return [];
    const map = new Map();

    clientsData.forEach(c => {
      if (!c) return;
      // 1. O próprio cliente já cadastrado
      const cNome = (c['Nome Completo'] || c['NOME'] || c['Nome'] || c['CLIENTE'] || c['NOME DO CLIENTE'] || '').trim();
      const cCpf = (c['CPF / CNPJ'] || c['CPF'] || c['CPF/CNPJ'] || '').trim();
      const cTel = (c['WhatsApp'] || c['TELEFONE'] || c['TELEFONE CLIENTE'] || c['Celular'] || c['TEL'] || '').trim();

      if (cNome && cNome.length >= 3) {
        const cpfDigits = cCpf.replace(/\D/g, '');
        const key = cpfDigits || cNome.toLowerCase();
        if (!map.has(key)) {
          map.set(key, {
            origem: 'Cliente',
            nome: cNome,
            cpf: cCpf,
            rg: c['RG'] || c['RG / IE'] || c['rg'] || '',
            nascimento: c['Data de Nascimento'] || c['DATA NASCIMENTO'] || c['DATA_NASCIMENTO'] || c['Dt. Nasc.'] || '',
            whatsapp: cTel,
            refNome1: c['Nome Referência 1'] || c['Nome Ref. 1'] || c['NOME_REF_1'] || '',
            ref1: c['Referência 1'] || c['REFERENCIA 1'] || c['Ref. 1'] || '',
            parentesco1: c['Parentesco Ref. 1'] || c['PARENTESCO REF. 1'] || '',
            refNome2: c['Nome Referência 2'] || c['Nome Ref. 2'] || c['NOME_REF_2'] || '',
            ref2: c['Referência 2'] || c['REFERENCIA 2'] || c['Ref. 2'] || '',
            parentesco2: c['Parentesco Ref. 2'] || c['PARENTESCO REF. 2'] || '',
            instagram: c['Instagram'] || '',
            facebook: c['Facebook'] || '',
            tiktok: c['TikTok'] || '',
            cep: c['CEP'] || '',
            rua: c['Rua'] || c['RUA'] || c['ENDEREÇO'] || c['Endereco'] || '',
            numero: c['Número'] || c['NUMERO'] || c['Nº'] || '',
            bairro: c['Bairro'] || c['BAIRRO'] || '',
            cidade: c['Cidade'] || c['CIDADE'] || '',
            estado: c['Estado'] || c['ESTADO'] || c['UF'] || '',
            fotoDoc: c['Foto Documento Cliente'] || c['fotoDocumentoCliente'] || c['FOTO_DOCUMENTO_CLIENTE'] || '',
            fotoComp: c['Foto Comprovante Residência Cliente'] || c['fotoComprovanteResidenciaCliente'] || c['FOTO_COMPROVANTE_CLIENTE'] || ''
          });
        }
      }

      // 2. Responsável já cadastrado em outro cliente
      const rNome = (c['Responsável Nome'] || c['Responsável'] || c['RESPONSAVEL'] || c['NOME RESPONSAVEL'] || '').trim();
      const rCpf = (c['Responsável CPF'] || c['RESPONSAVEL_CPF'] || '').trim();
      const rTel = (c['Responsável WhatsApp'] || c['RESPONSAVEL_WHATSAPP'] || c['RESPONSAVEL_TELEFONE'] || '').trim();

      if (rNome && rNome.length >= 3) {
        const cpfDigits = rCpf.replace(/\D/g, '');
        const key = cpfDigits || rNome.toLowerCase();
        if (!map.has(key)) {
          map.set(key, {
            origem: 'Responsável Cadastrado',
            nome: rNome,
            cpf: rCpf,
            rg: c['Responsável RG'] || c['RESPONSAVEL_RG'] || '',
            nascimento: c['Responsável Data de Nascimento'] || c['RESPONSAVEL_DATA_NASCIMENTO'] || '',
            whatsapp: rTel,
            refNome1: c['Responsável Nome Referência 1'] || c['Responsável Nome Ref. 1'] || c['RESPONSAVEL_NOME_REF_1'] || '',
            ref1: c['Responsável Referência 1'] || c['RESPONSAVEL_REF_1'] || '',
            parentesco1: c['Responsável Parentesco Ref. 1'] || c['RESPONSAVEL_PARENTESCO_1'] || '',
            refNome2: c['Responsável Nome Referência 2'] || c['Responsável Nome Ref. 2'] || c['RESPONSAVEL_NOME_REF_2'] || '',
            ref2: c['Responsável Referência 2'] || c['RESPONSAVEL_REF_2'] || '',
            parentesco2: c['Responsável Parentesco Ref. 2'] || c['RESPONSAVEL_PARENTESCO_2'] || '',
            instagram: c['Responsável Instagram'] || c['RESPONSAVEL_INSTAGRAM'] || '',
            facebook: c['Responsável Facebook'] || c['RESPONSAVEL_FACEBOOK'] || '',
            tiktok: c['Responsável TikTok'] || c['RESPONSAVEL_TIKTOK'] || '',
            cep: c['Responsável CEP'] || c['RESPONSAVEL_CEP'] || '',
            rua: c['Responsável Rua'] || c['RESPONSAVEL_RUA'] || c['RESPONSAVEL_ENDERECO'] || '',
            numero: c['Responsável Número'] || c['RESPONSAVEL_NUMERO'] || '',
            bairro: c['Responsável Bairro'] || c['RESPONSAVEL_BAIRRO'] || '',
            cidade: c['Responsável Cidade'] || c['RESPONSAVEL_CIDADE'] || '',
            estado: c['Responsável Estado'] || c['RESPONSAVEL_ESTADO'] || '',
            fotoDoc: c['Foto Documento Responsável'] || c['fotoDocumentoResponsavel'] || c['FOTO_DOCUMENTO_RESPONSAVEL'] || '',
            fotoComp: c['Foto Comprovante Residência Responsável'] || c['fotoComprovanteResidenciaResponsavel'] || c['FOTO_COMPROVANTE_RESPONSAVEL'] || ''
          });
        }
      }
    });

    return Array.from(map.values()).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [clientsData]);

  // Filtro de responsáveis pela busca do usuário (nome, CPF ou telefone)
  const filteredResponsibles = useMemo(() => {
    const q = (respSearchQuery || '').trim().toLowerCase();
    if (!q || q.length < 2) return [];
    const qDigits = q.replace(/\D/g, '');

    return availableResponsibles.filter(r => {
      const matchNome = r.nome.toLowerCase().includes(q);
      const matchCpf = qDigits.length >= 3 && r.cpf.replace(/\D/g, '').includes(qDigits);
      const matchTel = qDigits.length >= 3 && r.whatsapp.replace(/\D/g, '').includes(qDigits);
      return matchNome || matchCpf || matchTel;
    }).slice(0, 10);
  }, [availableResponsibles, respSearchQuery]);

  // Ação de preencher automaticamente os dados do responsável selecionado
  const handleSelectResponsible = (resp) => {
    if (!resp) return;
    setFormData(prev => ({
      ...prev,
      'Responsável Nome': resp.nome || prev['Responsável Nome'],
      'Responsável Data de Nascimento': resp.nascimento || prev['Responsável Data de Nascimento'],
      'Responsável CPF': resp.cpf || prev['Responsável CPF'],
      'Responsável RG': resp.rg || prev['Responsável RG'],
      'Responsável WhatsApp': resp.whatsapp || prev['Responsável WhatsApp'],
      'Responsável Nome Referência 1': resp.refNome1 || prev['Responsável Nome Referência 1'],
      'Responsável Referência 1': resp.ref1 || prev['Responsável Referência 1'],
      'Responsável Parentesco Ref. 1': resp.parentesco1 || prev['Responsável Parentesco Ref. 1'],
      'Responsável Nome Referência 2': resp.refNome2 || prev['Responsável Nome Referência 2'],
      'Responsável Referência 2': resp.ref2 || prev['Responsável Referência 2'],
      'Responsável Parentesco Ref. 2': resp.parentesco2 || prev['Responsável Parentesco Ref. 2'],
      'Responsável Instagram': resp.instagram || prev['Responsável Instagram'],
      'Responsável Facebook': resp.facebook || prev['Responsável Facebook'],
      'Responsável TikTok': resp.tiktok || prev['Responsável TikTok'],
      'Responsável CEP': resp.cep || prev['Responsável CEP'],
      'Responsável Rua': resp.rua || prev['Responsável Rua'],
      'Responsável Número': resp.numero || prev['Responsável Número'],
      'Responsável Bairro': resp.bairro || prev['Responsável Bairro'],
      'Responsável Cidade': resp.cidade || prev['Responsável Cidade'],
      'Responsável Estado': resp.estado || prev['Responsável Estado'],
      'Foto Documento Responsável': resp.fotoDoc || prev['Foto Documento Responsável'],
      'Foto Comprovante Residência Responsável': resp.fotoComp || prev['Foto Comprovante Residência Responsável']
    }));
    setResponsavelCpfError('');
    setLinkedRespInfo(resp.nome);
    setRespSearchQuery('');
    setIsRespSearchOpen(false);
  };

  // Limpar dados do responsável
  const handleClearResponsible = () => {
    setFormData(prev => ({
      ...prev,
      'Responsável Nome': '',
      'Responsável Data de Nascimento': '',
      'Responsável CPF': '',
      'Responsável RG': '',
      'Responsável WhatsApp': '',
      'Responsável Nome Referência 1': '',
      'Responsável Referência 1': '',
      'Responsável Parentesco Ref. 1': '',
      'Responsável Nome Referência 2': '',
      'Responsável Referência 2': '',
      'Responsável Parentesco Ref. 2': '',
      'Responsável Instagram': '',
      'Responsável Facebook': '',
      'Responsável TikTok': '',
      'Responsável CEP': '',
      'Responsável Rua': '',
      'Responsável Número': '',
      'Responsável Bairro': '',
      'Responsável Cidade': '',
      'Responsável Estado': '',
      'Foto Documento Responsável': '',
      'Foto Comprovante Residência Responsável': ''
    }));
    setResponsavelCpfError('');
    setLinkedRespInfo(null);
  };

  const handleStartEditClient = (client) => {
    if (!client) return;
    // Busca o registro original bruto em clientsData (evita carregar campos efêmeros de enrichedClients)
    const rawOriginal = (clientsData || []).find(
      (c) => c === client || (client.id && (c.id === client.id || c._id === client.id))
    ) || client;
    setEditingClientData(stripEphemeralClientFields(rawOriginal));

    const baseValues = extractClientEditFormValues(rawOriginal, null);
    setFormData({
      ...baseValues,
      // Campos Completos da OS pertencentes ao próprio cadastro (nunca carimbar campos de vendas antigas sobre CLIENTES_CADASTRADOS)
      numeroOS: rawOriginal['numeroOS'] || rawOriginal['OS DA VENDA'] || rawOriginal['OS'] || rawOriginal['VENDA_OS'] || '',
      medico: rawOriginal['medico'] || rawOriginal['MEDICO'] || rawOriginal['Médico'] || '',
      dataEntrega: rawOriginal['dataEntrega'] || rawOriginal['DATA ENTREGA ÓCULOS'] || rawOriginal['DATA_ENTREGA'] || rawOriginal['PREVISAO_ENTREGA'] || '',
      unidadeOS: rawOriginal['unidadeOS'] || rawOriginal['UNIDADE'] || rawOriginal['Cidade'] || rawOriginal['CIDADE'] || '',
      odEsf: rawOriginal['odEsf'] || rawOriginal['OD_ESF'] || '',
      odCil: rawOriginal['odCil'] || rawOriginal['OD_CIL'] || '',
      odEixo: rawOriginal['odEixo'] || rawOriginal['OD_EIXO'] || '',
      odDnp: rawOriginal['odDnp'] || rawOriginal['OD_DNP'] || '',
      odAlt: rawOriginal['odAlt'] || rawOriginal['OD_ALT'] || '',
      oeEsf: rawOriginal['oeEsf'] || rawOriginal['OE_ESF'] || '',
      oeCil: rawOriginal['oeCil'] || rawOriginal['OE_CIL'] || '',
      oeEixo: rawOriginal['oeEixo'] || rawOriginal['OE_EIXO'] || '',
      oeDnp: rawOriginal['oeDnp'] || rawOriginal['OE_DNP'] || '',
      oeAlt: rawOriginal['oeAlt'] || rawOriginal['OE_ALT'] || '',
      adicao: rawOriginal['adicao'] || rawOriginal['ADICAO'] || '',
      valorTotal: rawOriginal['valorTotal'] || rawOriginal['VALOR TOTAL'] || rawOriginal['VALOR DA VENDA'] || rawOriginal['VALOR DO ORÇAMENTO'] || rawOriginal['Valor Devido'] || '',
      valorEntrada: rawOriginal['valorEntrada'] || rawOriginal['VALOR ENTRADA'] || rawOriginal['SINAL'] || '',
      restante: rawOriginal['restante'] || rawOriginal['RESTANTE'] || '',
      formasPagamento: rawOriginal['formasPagamento'] || rawOriginal['FORMAS_PAGAMENTO'] || rawOriginal['MEIO_PAGAMENTO'] || rawOriginal['FORMA DE PAGAMENTO'] || '',
      observacoes: rawOriginal['observacoes'] || rawOriginal['OBSERVACOES'] || rawOriginal['Obs'] || ''
    });
    setDuplicateNameError('');
    setDuplicateCpfError('');
    setOsClientData(null);
    setOsSaleData(null);
    setProfileClientData(null);
    setIsAdding(true);
  };


  // Validação em tempo real de duplicidade de Nome e CPF
  useEffect(() => {
    if (!formData['Nome Completo'] && !formData['CPF / CNPJ']) {
      setDuplicateNameError('');
      setDuplicateCpfError('');
      return;
    }
    const check = checkClientDuplicate(formData, editingClientData, clientsData);
    setDuplicateNameError(check.errorName);
    setDuplicateCpfError(check.errorCpf);
  }, [
    formData['Nome Completo'],
    formData['CPF / CNPJ'],
    formData['Responsável Nome'],
    formData['Responsável CPF'],
    clientsData,
    editingClientData
  ]);

  const handleChange = (e) => {
    let { name, value } = e.target;

    if (name === 'CPF / CNPJ' || name === 'Responsável CPF') {
      value = formatCpfCnpjInput(value);
      if (name === 'CPF / CNPJ') setCpfError('');
      else setResponsavelCpfError('');
    } else if (name === 'CEP' || name === 'Responsável CEP') {
      value = formatCepInput(value);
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

    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const trimmedName = normalizePersonName(formData['Nome Completo'] || '');
    if (!trimmedName || trimmedName.length < 2) {
      alert('Informe o Nome Completo do cliente antes de salvar.');
      return;
    }

    const trimmedWhatsapp = String(formData['WhatsApp'] || '').trim();
    if (!trimmedWhatsapp || trimmedWhatsapp.replace(/\D/g, '').length < 8) {
      alert('Informe um WhatsApp / telefone válido do cliente (com DDD) antes de salvar.');
      return;
    }

    // Validação explícita de CPF/CNPJ do cliente e do responsável (se preenchidos)
    if (formData['CPF / CNPJ'] && !isValidCpfCnpj(formData['CPF / CNPJ'])) {
      setCpfError('CPF/CNPJ Incorreto');
      alert('O CPF/CNPJ do cliente está incorreto. Corrija os dígitos ou deixe o campo em branco para salvar.');
      return;
    }
    if (formData['Responsável CPF'] && !isValidCpfCnpj(formData['Responsável CPF'])) {
      setResponsavelCpfError('CPF/CNPJ Incorreto');
      alert('O CPF/CNPJ do responsável está incorreto. Corrija os dígitos ou deixe o campo em branco para salvar.');
      return;
    }

    // Validação de ano na Data de Nascimento (previne anos de 5 dígitos como "70719-08-05")
    const validateBirthDate = (rawDt, label) => {
      if (!rawDt) return true;
      const m = String(rawDt).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) {
        alert(`A ${label} está em formato inválido. Selecione uma data válida ou deixe em branco.`);
        return false;
      }
      const year = parseInt(m[1], 10);
      if (year < 1900 || year > 2100) {
        alert(`O ano da ${label} (${year}) é inválido. Informe um ano entre 1900 e 2100.`);
        return false;
      }
      return true;
    };
    if (!validateBirthDate(formData['Data de Nascimento'], 'Data de Nascimento do cliente')) return;
    if (!validateBirthDate(formData['Responsável Data de Nascimento'], 'Data de Nascimento do responsável')) return;

    // Verificação de duplicidade: não pode repetir Nome nem CPF a menos que seja Responsável
    const dupCheck = checkClientDuplicate({ ...formData, 'Nome Completo': trimmedName }, editingClientData, clientsData);
    if (dupCheck.isDuplicate) {
      if (dupCheck.errorCpf) {
        setDuplicateCpfError(dupCheck.errorCpf);
        alert(dupCheck.errorCpf);
      } else if (dupCheck.errorName) {
        setDuplicateNameError(dupCheck.errorName);
        alert(dupCheck.errorName);
      }
      return;
    }

    setIsSubmitting(true);
    
    const valorDevidoNum = parseCurrency(formData['Valor Devido']);
    const isEmDia = formData['Status de Pagamento'] === 'Em dia' || valorDevidoNum <= 0;

    try {
      if (editingClientData) {
        const updatedRowData = buildSanitizedClientUpdate(editingClientData, {
          ...formData,
          'Nome Completo': trimmedName
        });

        // 🛡️ Validação prévia do limite de 1 MB do Firestore antes de gravar
        const payloadBytes = estimateFirestoreDocBytes(updatedRowData);
        if (payloadBytes > FIRESTORE_SAFE_DOC_BYTES) {
          const kb = Math.round(payloadBytes / 1024);
          alert(`Não foi possível salvar: o cadastro com os anexos ficou com ${kb} KB (limite seguro: 950 KB). Remova ou substitua algum documento/foto por um arquivo menor.`);
          setIsSubmitting(false);
          return;
        }

        let saveResult = { ok: true, synced: true, queued: false };
        if (onUpdateClient) {
          const res = await onUpdateClient({ oldRow: editingClientData, newRow: updatedRowData });
          if (res && typeof res === 'object') saveResult = res;
        } else if (onUpdateRow) {
          const res = await onUpdateRow('CLIENTES_CADASTRADOS', editingClientData, updatedRowData);
          if (res && typeof res === 'object') saveResult = res;
        }

        if (saveResult.ok === false) {
          alert(saveResult.error || 'Erro ao salvar as alterações do cliente no banco de dados. Tente novamente.');
          setIsSubmitting(false);
          return;
        }

        if (saveResult.queued) {
          alert('Cadastro salvo localmente neste aparelho e enfileirado para sincronizar automaticamente assim que a conexão com a nuvem estabilizar.');
        }

        // 🛡️ Propagação de identidade do cliente editado (Nome, CPF, WhatsApp, Cidade, Responsável) para OS/Vendas, Contas a Receber e Fluxo de Caixa
        const oldName = String(editingClientData['Nome Completo'] || editingClientData['NOME'] || '').trim();
        const oldCpf = String(editingClientData['CPF / CNPJ'] || editingClientData['CPF'] || '').trim();
        const oldPhone = String(editingClientData['WhatsApp'] || editingClientData['TELEFONE'] || '').trim();
        const oldRespName = String(editingClientData['Responsável Nome'] || editingClientData['Responsável'] || '').trim();
        const oldRespCpf = String(editingClientData['Responsável CPF'] || '').trim();
        const newCpf = String(updatedRowData['CPF / CNPJ'] || updatedRowData['CPF'] || '').trim();
        const newPhone = String(updatedRowData['WhatsApp'] || updatedRowData['TELEFONE'] || '').trim();
        const newRespName = String(updatedRowData['Responsável Nome'] || updatedRowData['Responsável'] || '').trim();
        const newRespCpf = String(updatedRowData['Responsável CPF'] || '').trim();
        const identityChanged = (oldName !== trimmedName) || (oldCpf !== newCpf) || (oldPhone !== newPhone) || (oldRespName !== newRespName) || (oldRespCpf !== newRespCpf);

        if (identityChanged && onUpdateRow) {
          const salesSheet = data?.['Registro_Vendas'] ? 'Registro_Vendas' : 'BD MARKETING';
          const linkedSales = (salesData || []).filter(s => s && isSameClient(editingClientData, s));
          for (const sale of linkedSales) {
            const isTitularSame = !sale.TITULAR_NOME || String(sale.TITULAR_NOME).trim().toLowerCase() === oldName.toLowerCase();
            await onUpdateRow(salesSheet, sale, {
              ...sale,
              ...(isTitularSame ? {
                CLIENTE: trimmedName, 'NOME CLIENTE': trimmedName, NOME: trimmedName, TITULAR_NOME: trimmedName
              } : {}),
              CPF: newCpf, CLIENTE_CPF: newCpf, 'CPF / CNPJ': newCpf,
              TELEFONE: newPhone, WhatsApp: newPhone,
              ...(oldRespName !== newRespName || oldRespCpf !== newRespCpf ? {
                RESPONSAVEL_NOME: newRespName, RESPONSAVEL: newRespName, 'Responsável Nome': newRespName, 'Responsável Legal': newRespName,
                RESPONSAVEL_CPF: newRespCpf, 'Responsável CPF': newRespCpf
              } : {})
            }).catch(() => {});
          }
          const linkedReceber = (receberData || []).filter(r => r && isSameClient(editingClientData, r));
          for (const inv of linkedReceber) {
            const isRespPayer = inv.TITULAR_TIPO === 'responsavel' || inv.PAGADOR_TIPO === 'Responsável';
            await onUpdateRow('CONTAS_RECEBER', inv, {
              ...inv,
              ...(!isRespPayer ? {
                CLIENTE: trimmedName, 'NOME CLIENTE': trimmedName, NOME: trimmedName, PAGADOR: trimmedName, PAGADOR_NOME: trimmedName,
                CPF: newCpf, CLIENTE_CPF: newCpf, PAGADOR_CPF: newCpf
              } : {
                PACIENTE: trimmedName,
                ...(oldRespName !== newRespName ? { CLIENTE: newRespName, PAGADOR: newRespName, PAGADOR_NOME: newRespName } : {}),
                ...(oldRespCpf !== newRespCpf ? { CPF: newRespCpf, CLIENTE_CPF: newRespCpf, PAGADOR_CPF: newRespCpf } : {})
              }),
              RESPONSAVEL_NOME: newRespName, 'Responsável Legal': newRespName, RESPONSAVEL_CPF: newRespCpf, 'Responsável CPF': newRespCpf
            }).catch(() => {});
          }
          const linkedFluxo = (data?.['FLUXO_CAIXA'] || []).filter(m => m && (
            (editingClientData.id && m.CLIENTE_ID === editingClientData.id) ||
            (oldCpf && (m.CPF === oldCpf || m.CLIENTE_CPF === oldCpf)) ||
            (oldName && String(m.cliente || m.CLIENTE || '').trim().toLowerCase() === oldName.toLowerCase())
          ));
          for (const mov of linkedFluxo) {
            await onUpdateRow('FLUXO_CAIXA', mov, {
              ...mov,
              cliente: trimmedName, CLIENTE: trimmedName, CPF: newCpf, CLIENTE_CPF: newCpf
            }).catch(() => {});
          }
        }
        // 🛡️ Importante: editar dados cadastrais do cliente NUNCA quita parcelas em CONTAS_RECEBER automaticamente.
        // Baixas financeiras devem ocorrer apenas por ação explícita no ERP ou no modal de recebimento.
      } else {
        const effectiveCity = normalizeClientCityName(formData['Cidade'] || userCity || 'Cajati') || 'Cajati';
        // 🛡️ SEMPRE gera um ID novo e exclusivo para novo cadastro (jamais reutiliza formData.id de uma edição cancelada!)
        const freshClientId = `client_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
        const { id: _discardedId, ...formWithoutId } = formData;
        const newRowWithId = buildSanitizedClientUpdate({}, {
          ...formWithoutId,
          'Nome Completo': trimmedName,
          'Cidade': effectiveCity,
          'Data de Cadastro': new Date().toLocaleDateString('pt-BR'),
          id: freshClientId
        });

        const payloadBytes = estimateFirestoreDocBytes(newRowWithId);
        if (payloadBytes > FIRESTORE_SAFE_DOC_BYTES) {
          const kb = Math.round(payloadBytes / 1024);
          alert(`Não foi possível cadastrar: o cadastro com os anexos ficou com ${kb} KB (limite seguro: 950 KB). Remova ou substitua algum documento/foto por um arquivo menor.`);
          setIsSubmitting(false);
          return;
        }

        let addResult = { ok: true, synced: true, queued: false };
        if (onAddClient) {
          const res = await onAddClient(newRowWithId);
          if (res && typeof res === 'object') addResult = res;
        }

        if (addResult.ok === false) {
          alert(addResult.error || 'Erro ao cadastrar o cliente no banco de dados. Tente novamente.');
          setIsSubmitting(false);
          return;
        }

        if (addResult.queued) {
          alert('Cliente salvo localmente neste aparelho e enfileirado para sincronizar automaticamente assim que a conexão com a nuvem estabilizar.');
        }

        // Sincronização Bidirecional: se o cliente é novo e já tem saldo devedor, cadastra em Contas a Receber no ERP com vínculo estrito por ID/CPF
        if (!isEmDia && valorDevidoNum > 0 && onAddRow) {
          await onAddRow('CONTAS_RECEBER', {
            DESCRICAO: `Saldo Inicial / Cadastro (${formData['Marca de Lente'] || 'Lente'} + ${formData['Modelo de Armação'] || 'Armação'})`.trim(),
            CLIENTE_ID: newRowWithId.id,
            CLIENTE_CPF: newRowWithId['CPF / CNPJ'] || newRowWithId['CPF'] || '',
            CPF: newRowWithId['CPF / CNPJ'] || newRowWithId['CPF'] || '',
            CLIENTE: trimmedName || 'Cliente',
            NOME: trimmedName || 'Cliente',
            VENDA_OS: '',
            VALOR: valorDevidoNum.toFixed(2).replace('.', ','),
            DATA_VENCIMENTO: formData['Data de Vencimento'] || new Date().toISOString().split('T')[0],
            DATA_RECEBIMENTO: '',
            STATUS: 'Pendente',
            MEIO_PAGAMENTO: 'OS / A Definir',
            OBSERVACOES: 'Gerado automaticamente ao cadastrar o cliente'
          });
        }
      }
    } catch (err) {
      console.error('Erro ao salvar cliente:', err);
      alert(err?.message || 'Erro ao salvar cadastro do cliente. Tente novamente.');
      setIsSubmitting(false);
      return;
    }
    
    setIsSubmitting(false);
    setSuccess(true);
    
    setTimeout(() => {
      setSuccess(false);
      resetClientForm(userCity || '');
      setIsAdding(false);
    }, 1500);
  };

  // Sincronização em Tempo Real com o ERP Financeiro (CONTAS_RECEBER) e Vendas / OSs (salesData)
  const enrichedClients = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    const clean = (val) => String(val || '').toLowerCase().trim();
    const cleanDigits = (val) => String(val || '').replace(/\D/g, '');

    return (clientsData || []).map(client => {
      const clientNameNorm = clean(client['Nome Completo'] || client['NOME'] || client['CLIENTE'] || client['Nome']);
      const clientCpfDigits = cleanDigits(client['CPF / CNPJ'] || client['CPF'] || client['CNPJ']);
      const respNameNorm = clean(
        client['Responsável Nome'] || 
        client['Responsável Legal'] || 
        client['RESPONSAVEL_NOME'] || 
        client['responsavelNome'] ||
        client['Nome Responsável']
      );
      const respCpfDigits = cleanDigits(
        client['Responsável CPF'] || 
        client['RESPONSAVEL_CPF'] || 
        client['responsavelCpf'] ||
        client['CPF Responsável']
      );

      // Obter todas as duplicatas/boletos associadas a este cliente no ERP (cruzando titular e responsável)
      const clientInvoices = (receberData || []).filter(conta => {
        if (!conta) return false;
        if (isSameClient(client, conta)) return true;

        const cCpfDigits = cleanDigits(conta.CPF || conta.CLIENTE_CPF || conta['CPF / CNPJ'] || conta.cpf);
        const cClientName = clean(conta.CLIENTE || conta.NOME || conta['Nome Completo'] || conta.cliente);
        const cPaciente = clean(conta.PACIENTE || conta.NOME_BENEFICIARIO || conta.CLIENTE_BENEFICIARIO || conta.paciente);
        const cPagadorName = clean(conta.PAGADOR_NOME || conta.BOLETO_PAGADOR_NOME || conta.TITULAR_PARCELA || conta['Nome Pagador']);
        const cPagadorCpf = cleanDigits(conta.PAGADOR_CPF || conta.BOLETO_PAGADOR_CPF || conta['CPF Pagador']);
        const cRespName = clean(conta.RESPONSAVEL_NOME || conta.RESPONSAVEL_LEGAL || conta['Responsável Nome'] || conta.RESPONSAVEL);
        const cRespCpf = cleanDigits(conta.RESPONSAVEL_CPF || conta['Responsável CPF']);

        if (clientCpfDigits && clientCpfDigits.length >= 7) {
          if (cCpfDigits === clientCpfDigits || cPagadorCpf === clientCpfDigits || cRespCpf === clientCpfDigits) return true;
        }
        if (clientNameNorm && clientNameNorm.length >= 3) {
          if (
            cClientName === clientNameNorm || 
            cPaciente === clientNameNorm || 
            cPagadorName === clientNameNorm || 
            cRespName === clientNameNorm ||
            (clientNameNorm.length >= 5 && cClientName && (cClientName.includes(clientNameNorm) || clientNameNorm.includes(cClientName))) ||
            (clientNameNorm.length >= 5 && cPaciente && (cPaciente.includes(clientNameNorm) || clientNameNorm.includes(cPaciente)))
          ) return true;
        }
        if (respCpfDigits && respCpfDigits.length >= 7) {
          if (cCpfDigits === respCpfDigits || cPagadorCpf === respCpfDigits || cRespCpf === respCpfDigits) return true;
        }
        if (respNameNorm && respNameNorm.length >= 3) {
          if (cClientName === respNameNorm || cPagadorName === respNameNorm || cRespName === respNameNorm) return true;
        }
        return false;
      });

      // Vincula e enriquece a OS mais recente da cliente a partir de salesData
      const clientSales = (salesData || []).filter(sale => isSameClient(client, sale));
      const latestSaleWithOS = clientSales.slice().reverse().find(s => s['OS DA VENDA'] || s['OS'] || s['VENDA_OS'] || s['numeroOS'] || s['osNumber']);
      const resolvedOS = client['numeroOS'] || client['OS DA VENDA'] || client['OS'] || client['VENDA_OS'] || latestSaleWithOS?.['OS DA VENDA'] || latestSaleWithOS?.['OS'] || latestSaleWithOS?.['VENDA_OS'] || latestSaleWithOS?.['numeroOS'] || '';
      const resolvedLente = client['Marca de Lente'] || client['LENTE'] || latestSaleWithOS?.['LENTE'] || latestSaleWithOS?.['PRODUTO'] || '';
      const resolvedArmacao = client['Modelo de Armação'] || client['ARMAÇÃO'] || latestSaleWithOS?.['ARMAÇÃO'] || '';
      const resolvedValorTotal = client['valorTotal'] || client['VALOR TOTAL'] || latestSaleWithOS?.['VALOR TOTAL'] || latestSaleWithOS?.['VALOR DA VENDA'] || '';
      const resolvedValorEntrada = client['valorEntrada'] || client['VALOR ENTRADA'] || client['SINAL'] || latestSaleWithOS?.['VALOR ENTRADA'] || latestSaleWithOS?.['SINAL'] || '';
      const resolvedRestante = client['restante'] || client['RESTANTE'] || latestSaleWithOS?.['RESTANTE'] || '';
      const resolvedFormasPagamento = client['formasPagamento'] || client['FORMAS_PAGAMENTO'] || latestSaleWithOS?.['FORMAS_PAGAMENTO'] || latestSaleWithOS?.['FORMA_PAGTO'] || '';

      // Reconciliação com parcelas de boletos programadas em vendas/OSs ainda não confirmadas em CONTAS_RECEBER
      const pendingSalesInvoices = [];
      clientSales.forEach(sale => {
        let parcs = [];
        try {
          if (Array.isArray(sale.parcelas)) parcs = sale.parcelas;
          else if (sale['PARCELAS_JSON']) parcs = typeof sale['PARCELAS_JSON'] === 'string' ? JSON.parse(sale['PARCELAS_JSON']) : sale['PARCELAS_JSON'];
        } catch (_) { parcs = []; }

        if (Array.isArray(parcs) && parcs.length > 0) {
          parcs.forEach((p, idx) => {
            const numP = p.numero || (idx + 1);
            const totP = p.totalParcelas || parcs.length;
            const dueIso = p.vencimento || p.dataVencimento || '';
            const alreadyExists = clientInvoices.some(inv => {
              const invDoc = String(inv.DOCUMENTO || inv.DESCRICAO || '').toLowerCase();
              return invDoc.includes(`${numP}/${totP}`);
            });
            if (!alreadyExists && p.status !== 'Recebido' && p.status !== 'Pago' && !p.pago) {
              pendingSalesInvoices.push({
                STATUS: p.status || 'Pendente',
                VALOR: p.valor,
                DATA_VENCIMENTO: dueIso,
                VENCIMENTO: dueIso
              });
            }
          });
        }
      });
      const allClientInvoices = [...clientInvoices, ...pendingSalesInvoices];

      if (allClientInvoices.length > 0) {
        let totalPendente = 0;
        let totalVencido = 0;
        let totalRecebido = 0;
        let proximoVencimento = null;

        allClientInvoices.forEach(inv => {
          const st = String(inv.STATUS || inv.status || 'Pendente').trim();
          const val = parseCurrency(inv.VALOR || inv.valor);
          const venc = inv.DATA_VENCIMENTO || inv['DATA VENCIMENTO'] || inv.VENCIMENTO;
          const isPago = st === 'Recebido' || st === 'Pago';

          if (isPago) {
            totalRecebido += val;
          } else {
            totalPendente += val;
            if (venc && String(venc) < today) {
              totalVencido += val;
            }
            if (venc && (!proximoVencimento || String(venc) < String(proximoVencimento))) {
              proximoVencimento = venc;
            }
          }
        });

        let statusReal = 'Em dia';
        if (totalVencido > 0) {
          statusReal = 'Inadimplente';
        } else if (totalPendente > 0) {
          statusReal = 'Pendente';
        }

        return {
          ...client,
          'Valor Devido': totalPendente > 0 ? totalPendente.toFixed(2).replace('.', ',') : '0,00',
          'Status de Pagamento': statusReal,
          'Data de Vencimento': proximoVencimento || client['Data de Vencimento'] || '',
          numeroOS: resolvedOS,
          'OS DA VENDA': resolvedOS,
          'OS': resolvedOS,
          'Marca de Lente': resolvedLente,
          'Modelo de Armação': resolvedArmacao,
          valorTotal: resolvedValorTotal,
          valorEntrada: resolvedValorEntrada,
          restante: resolvedRestante,
          formasPagamento: resolvedFormasPagamento,
          _totalRecebidoERP: totalRecebido,
          _totalPendenteERP: totalPendente,
          _totalVencidoERP: totalVencido,
          _qtdBoletos: allClientInvoices.length
        };
      }

      // Se não houver duplicatas em CONTAS_RECEBER, utiliza o saldo de cadastro
      const saldoCadastro = parseCurrency(client['Valor Devido'] || client['VALOR DEVIDO']);
      const statusCadastro = client['Status de Pagamento'] || (saldoCadastro > 0 ? 'Inadimplente' : 'Em dia');

      return {
        ...client,
        'Valor Devido': saldoCadastro > 0 ? saldoCadastro.toFixed(2).replace('.', ',') : '0,00',
        'Status de Pagamento': statusCadastro,
        numeroOS: resolvedOS,
        'OS DA VENDA': resolvedOS,
        'OS': resolvedOS,
        'Marca de Lente': resolvedLente,
        'Modelo de Armação': resolvedArmacao,
        valorTotal: resolvedValorTotal,
        valorEntrada: resolvedValorEntrada,
        restante: resolvedRestante,
        formasPagamento: resolvedFormasPagamento,
        _totalRecebidoERP: 0,
        _totalPendenteERP: saldoCadastro,
        _totalVencidoERP: statusCadastro === 'Inadimplente' ? saldoCadastro : 0,
        _qtdBoletos: 0
      };
    });
  }, [clientsData, receberData, salesData]);

  // Indicadores Consolidados do ERP para a Gestão de Clientes
  const financialSummary = useMemo(() => {
    let totalClientes = enrichedClients.length;
    let emDiaCount = 0;
    let inadimplentesCount = 0;
    let totalAReceber = 0;

    enrichedClients.forEach(c => {
      const st = c['Status de Pagamento'];
      const devido = parseCurrency(c['Valor Devido']);
      if (st === 'Inadimplente' || st === 'Pendente' || devido > 0) {
        inadimplentesCount++;
      } else {
        emDiaCount++;
      }
      totalAReceber += devido;
    });

    return { totalClientes, emDiaCount, inadimplentesCount, totalAReceber };
  }, [enrichedClients]);

  const filteredData = useMemo(() => {
    return enrichedClients.filter(client => {
      if (activeTab === 'todos') return true;
      const status = client['Status de Pagamento'];
      if (activeTab === 'inadimplentes') return status === 'Inadimplente' || status === 'Pendente';
      return status === 'Em dia';
    });
  }, [enrichedClients, activeTab]);

  const handleOpenOSModal = (client) => {
    if (!client) return;

    let recentSale = null;
    if (Array.isArray(salesData) && salesData.length > 0) {
      const clientSales = salesData.filter(sale => isSameClient(client, sale));
      if (clientSales.length > 0) {
        const getSaleTime = (s) => {
          if (s.timestamp && typeof s.timestamp === 'number') return s.timestamp;
          if (s.dataHora) {
            const t = new Date(s.dataHora).getTime();
            if (!isNaN(t)) return t;
          }
          const rawDate = s['DATA  DA VENDA'] || s['DATA DA VENDA'] || s['DATA_VENDA'] || s['Data da Venda'] || s['DATA'] || '';
          if (rawDate) {
            if (/^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
              const t = new Date(rawDate).getTime();
              if (!isNaN(t)) return t;
            } else if (/^\d{2}\/\d{2}\/\d{4}/.test(rawDate)) {
              const parts = String(rawDate).split(/[\/\s,:]+/);
              if (parts.length >= 3) {
                const [d, m, y] = parts;
                const hh = parts[3] || '00';
                const mm = parts[4] || '00';
                const ss = parts[5] || '00';
                const t = new Date(`${y}-${m}-${d}T${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:${ss.padStart(2, '0')}`).getTime();
                if (!isNaN(t)) return t;
              }
            }
          }
          return 0;
        };

        const activeSales = clientSales.filter(sale => {
          const st = String(sale['STATUS_OS'] || sale['SITUAÇÃO'] || sale['STATUS'] || '').toLowerCase();
          return !['cancelado', 'cancelada'].includes(st);
        });
        const pool = activeSales.length > 0 ? activeSales : clientSales;
        recentSale = [...pool].reverse().sort((a, b) => getSaleTime(b) - getSaleTime(a))[0];
      }
    }

    const recentSaleOS = String(
      recentSale?.['OS DA VENDA'] ||
      recentSale?.['OS'] ||
      recentSale?.['VENDA_OS'] ||
      recentSale?.numeroOS ||
      recentSale?.osNumero ||
      ''
    ).trim();

    // 🛡️ Somente vincula recentSale se for uma venda órfã recém-lançada SEM número de OS!
    // Caso todas as vendas anteriores já tenham OS, abre em modo de NOVA OS com numeração sequencial automática da cidade!
    if (recentSale && !recentSaleOS) {
      const rawTotal = recentSale['VALOR TOTAL'] || recentSale['VALOR DA VENDA'] || recentSale.valorTotal || '';
      const rawEntrada = recentSale['VALOR ENTRADA'] !== undefined && recentSale['VALOR ENTRADA'] !== '' 
        ? recentSale['VALOR ENTRADA'] 
        : (recentSale['SINAL'] !== undefined && recentSale['SINAL'] !== '' ? recentSale['SINAL'] : (recentSale.valorEntrada ?? ''));
      const rawRestante = recentSale['RESTANTE'] !== undefined && recentSale['RESTANTE'] !== '' 
        ? recentSale['RESTANTE'] 
        : (recentSale.restante ?? '');
      const rawFormas = recentSale['FORMAS_PAGAMENTO'] || recentSale['FORMA_PAGTO'] || recentSale['FORMA DE PAGAMENTO'] || recentSale.formasPagamento || '';
      const rawFormaEntrada = recentSale['FORMA_ENTRADA'] || recentSale.formaPagamentoEntrada || '';
      const rawFormaRestante = recentSale['FORMA_RESTANTE'] || recentSale.formaPagamentoRestante || '';
      let rawParcelas = [];
      try {
        if (Array.isArray(recentSale.parcelas) && recentSale.parcelas.length > 0) {
          rawParcelas = recentSale.parcelas;
        } else if (recentSale['PARCELAS_JSON']) {
          rawParcelas = typeof recentSale['PARCELAS_JSON'] === 'string' ? JSON.parse(recentSale['PARCELAS_JSON']) : recentSale['PARCELAS_JSON'];
        }
      } catch (e) {}
      const rawItens = recentSale.itens || recentSale.cart || client.itens || [];
      const rawSaleId = recentSale.id || recentSale['_id'] || recentSale.saleId || recentSale['ID'] || '';

      const numTotal = parseCurrency(rawTotal);
      const numEntrada = parseCurrency(rawEntrada);
      let calculatedRestante = typeof rawRestante === 'number' ? rawRestante.toFixed(2).replace('.', ',') : String(rawRestante || '');
      if ((!calculatedRestante || calculatedRestante === '0,00' || calculatedRestante === '0') && numTotal > numEntrada) {
        calculatedRestante = (numTotal - numEntrada).toFixed(2).replace('.', ',');
      }

      const enrichedClient = {
        ...client,
        numeroOS: '',
        'OS DA VENDA': '',
        'OS': '',
        'VENDA_OS': '',
        'Marca de Lente': recentSale['LENTE'] || recentSale['Marca de Lente'] || client['Marca de Lente'] || client['Lente'] || '',
        'Modelo de Armação': recentSale['ARMAÇÃO'] || recentSale['Modelo de Armação'] || client['Modelo de Armação'] || client['Armação'] || '',
        valorTotal: typeof rawTotal === 'number' ? rawTotal.toFixed(2).replace('.', ',') : String(rawTotal || ''),
        valorEntrada: typeof rawEntrada === 'number' ? rawEntrada.toFixed(2).replace('.', ',') : String(rawEntrada || ''),
        restante: calculatedRestante || '0,00',
        formasPagamento: rawFormas,
        formaPagamentoEntrada: rawFormaEntrada,
        formaPagamentoRestante: rawFormaRestante,
        parcelas: rawParcelas,
        itens: rawItens,
        saleId: rawSaleId
      };

      setForceNewOSInModal(true);
      setOsClientData(enrichedClient);
      setOsSaleData(recentSale);
    } else {
      const cleanClientForNewOS = {
        ...client,
        numeroOS: '',
        'OS DA VENDA': '',
        'OS': '',
        'VENDA_OS': '',
        valorTotal: '',
        valorEntrada: '',
        restante: '',
        formasPagamento: '',
        formaPagamentoEntrada: '',
        formaPagamentoRestante: '',
        parcelas: [],
        itens: []
      };
      setForceNewOSInModal(true);
      setOsClientData(cleanClientForNewOS);
      setOsSaleData(null);
    }
  };

  const handleSaveAndPrintOS = (osData) => {
    const isMulti = Boolean(osData?.isMultiOS && Array.isArray(osData?.orders) && osData.orders.length > 0);
    const ordersList = isMulti ? osData.orders : [osData];
    const primaryOrder = ordersList[0] || osData;
    const clientSnapshot = osClientData ? { ...osClientData } : {};
    const saleCity = normalizeStoreCity(
      primaryOrder.selectedCity || primaryOrder.unidade || osData.selectedCity || osData.unidade || (currentUser?.role === 'vendedor' ? (currentUser.city || currentUser.assignedStore) : null) || clientSnapshot['UNIDADE'] || clientSnapshot['LOJA'] || clientSnapshot['Cidade'] || clientSnapshot['CIDADE'],
      'Cajati'
    );
    const enforcedPrimaryOS = enforceCityOSPrefix(
      primaryOrder.numeroOS || osData.numeroOS,
      saleCity,
      salesData,
      isMulti ? { osIndex: 1, totalOS: ordersList.length } : {}
    );
    const enforcedBaseOS = stripOSSubIndex(enforcedPrimaryOS);

    setOsDataForPrint(isMulti ? {
      ...primaryOrder,
      numeroOS: enforcedPrimaryOS,
      clientData: clientSnapshot,
      selectedCity: saleCity,
      unidade: saleCity,
      multiOrders: ordersList.map((o, idx) => {
        const unitItem = normalizeStoreCity(o.selectedCity || o.unidade || saleCity, saleCity);
        const numItem = enforceCityOSPrefix(o.numeroOS || `${enforcedBaseOS}-${idx + 1}`, unitItem, salesData, { osIndex: idx + 1, totalOS: ordersList.length });
        return {
          ...o,
          numeroOS: numItem,
          clientData: clientSnapshot,
          selectedCity: unitItem,
          unidade: unitItem
        };
      }),
      orders: ordersList.map((o, idx) => {
        const unitItem = normalizeStoreCity(o.selectedCity || o.unidade || saleCity, saleCity);
        const numItem = enforceCityOSPrefix(o.numeroOS || `${enforcedBaseOS}-${idx + 1}`, unitItem, salesData, { osIndex: idx + 1, totalOS: ordersList.length });
        return {
          ...o,
          numeroOS: numItem,
          clientData: clientSnapshot,
          selectedCity: unitItem,
          unidade: unitItem
        };
      })
    } : {
      ...osData,
      numeroOS: enforcedPrimaryOS,
      clientData: clientSnapshot,
      selectedCity: saleCity,
      unidade: saleCity
    });

    // Automatically fallback to subtracting valorTotal - valorEntrada if restante is somehow missing or malformed
    let osRestante = parseCurrency(primaryOrder.restante ?? osData.restante);
    const primaryTotalStr = primaryOrder.valorTotal ?? osData.valorTotal;
    const primaryEntradaStr = primaryOrder.valorEntrada ?? osData.valorEntrada;
    if (osRestante === 0 && parseCurrency(primaryTotalStr) > 0) {
      osRestante = Math.max(0, parseCurrency(primaryTotalStr) - parseCurrency(primaryEntradaStr));
    }

    // NOTA: As duplicatas no financeiro (CONTAS_RECEBER) e o débito na ficha do cliente (Valor Devido)
    // NÃO são gerados no momento da emissão da OS. A nova OS entra com status "Aguardando Confirmação" (Azul).
    // A administração/financeiro confere o pagamento na tela de Gestão de OS e, ao confirmar,
    // as duplicatas são geradas no financeiro e a OS é liberada para montagem no laboratório!

    // Salvar automaticamente a(s) nova(s) OS em Registro_Vendas com status 'Aguardando Confirmação'
    if (onAddSale && osClientData) {
      const clientId = osClientData.id || osClientData['_id'] || osClientData.CLIENTE_ID || '';
      const clientCpf = String(osClientData['CPF / CNPJ'] || osClientData['CPF'] || '').trim();
      const clientName = osClientData['Nome Completo'] || osClientData['NOME'] || 'Cliente';
      const todayStr = new Date().toLocaleDateString('pt-BR');
      const dataVendaStr = primaryOrder.dataVenda || osData.dataVenda || todayStr;
      const resolvedFormaEntrada = primaryOrder.formaPagamentoEntrada || primaryOrder.FORMA_ENTRADA || osData.formaPagamentoEntrada || osData.FORMA_ENTRADA || '';
      const resolvedFormaRestante = primaryOrder.formaPagamentoRestante || primaryOrder.FORMA_RESTANTE || osData.formaPagamentoRestante || osData.FORMA_RESTANTE || '';
      const primaryNumOS = enforcedPrimaryOS;

      const resolvedClientResp = resolveDistinctResponsible(primaryOrder || osData || {}, osClientData);
      const effectiveRespName = resolvedClientResp.respName;
      const effectiveRespCpf = resolvedClientResp.respCpf;
      const boletoTitularTipo = primaryOrder?.boletoTitularTipo || osData?.boletoTitularTipo || 'cliente';
      const isRespTitular = boletoTitularTipo === 'responsavel' && Boolean(effectiveRespName);
      const titularPagadorName = isRespTitular ? effectiveRespName : clientName;
      const titularPagadorCpf = isRespTitular ? (effectiveRespCpf || clientCpf) : clientCpf;

      let primaryExistingSale = null;
      ordersList.forEach((orderItem, idx) => {
        const isSecondary = idx > 0 || Boolean(orderItem.isSecondaryOS);
        const itemUnit = normalizeStoreCity(orderItem.selectedCity || orderItem.unidade || saleCity, saleCity);
        const itemOsNum = enforceCityOSPrefix(
          orderItem.numeroOS || (idx === 0 ? primaryNumOS : `${enforcedBaseOS}-${idx + 1}`),
          itemUnit,
          salesData,
          isMulti ? { osIndex: idx + 1, totalOS: ordersList.length } : {}
        );
        const itemTotal = isSecondary ? '0,00' : (orderItem.valorTotal || primaryTotalStr || '0,00');
        const itemEntrada = isSecondary ? '0,00' : (orderItem.valorEntrada || primaryEntradaStr || '0,00');
        const itemRestante = isSecondary ? '0,00' : (orderItem.restante || (osRestante > 0 ? osRestante.toFixed(2).replace('.', ',') : '0,00'));
        const itemFormas = isSecondary
          ? `Faturamento Unificado (Ver OS #${primaryNumOS})`
          : (orderItem.formasPagamento || osData.formasPagamento || '');
        const itemObservacoes = isSecondary
          ? `${orderItem.observacoes ? orderItem.observacoes + ' | ' : ''}[Faturamento Unificado na OS #${primaryNumOS}]`
          : (orderItem.observacoes || '');

        const nowIso = new Date().toISOString();
        const nowTimeStr = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const nowDateTimeStr = new Date().toLocaleString('pt-BR');
        const nowTimestamp = Date.now();
        const resolvedLoja = resolveOSUnit({ numeroOS: itemOsNum, unidade: saleCity, cidade: saleCity }, osClientData) || saleCity;

        const salePayload = {
          ...(idx === 0 && osSaleData && !osSaleData['OS DA VENDA'] ? osSaleData : {}),
          'CLIENTE_ID': clientId,
          'CLIENTE_CPF': clientCpf,
          'CPF': clientCpf,
          'dataHora': nowIso,
          'timestamp': nowTimestamp,
          'DATA_HORA': nowDateTimeStr,
          'hora': nowTimeStr,
          'HORA': nowTimeStr,
          'DATA  DA VENDA': dataVendaStr,
          'DATA DA VENDA': dataVendaStr,
          'DATA_VENDA': dataVendaStr,
          'Data da Venda': dataVendaStr,
          'data_venda': dataVendaStr,
          'DATA': dataVendaStr,
          'data': dataVendaStr,
          'PRODUTO': [orderItem.armacao, orderItem.lente].filter(Boolean).join(' + ') || 'Óculos Completo',
          'LENTE': orderItem.lente || '',
          'ARMAÇÃO': orderItem.armacao || '',
          'COR': orderItem.cor || '',
          'MATERIAL': orderItem.material || '',
          'TRATAMENTO': orderItem.tratamento || '',
          'REFERENCIA_SKU': orderItem.referenciaSku || '',
          'DETALHES': orderItem.detalhes || '',
          'VALOR TOTAL': itemTotal,
          'VALOR DA VENDA': itemTotal,
          'VALOR ENTRADA': itemEntrada,
          'SINAL': itemEntrada,
          'RESTANTE': itemRestante,
          'FORMAS_PAGAMENTO': itemFormas,
          'FORMA_ENTRADA': resolvedFormaEntrada,
          'formaPagamentoEntrada': resolvedFormaEntrada,
          'FORMA_RESTANTE': resolvedFormaRestante,
          'formaPagamentoRestante': resolvedFormaRestante,
          'SITUAÇÃO': 'Aguardando Confirmação',
          'STATUS_OS': 'Aguardando Confirmação',
          'OS DA VENDA': itemOsNum,
          'OS': itemOsNum,
          'VENDA_OS': itemOsNum,
          'numeroOS': itemOsNum,
          'PREVISAO_ENTREGA': orderItem.dataEntrega || primaryOrder.dataEntrega || todayStr,
          'LABORATORIO': orderItem.laboratorio || primaryOrder.laboratorio || '',
          'NOME CLIENTE': clientName,
          'CLIENTE': clientName,
          'NOME': clientName,
          'PACIENTE': orderItem.nomePessoa || orderItem.PACIENTE || clientName,
          'NOME_BENEFICIARIO': orderItem.nomePessoa || orderItem.PACIENTE || clientName,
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
          'BOLETO_TITULAR_TIPO': boletoTitularTipo,
          'boletoTitularTipo': boletoTitularTipo,
          'BOLETO_PAGADOR_NOME': titularPagadorName,
          'boletoPagadorNome': titularPagadorName,
          'BOLETO_PAGADOR_CPF': titularPagadorCpf,
          'boletoPagadorCpf': titularPagadorCpf,
          'TITULAR_BOLETO': isRespTitular ? 'Responsável' : 'Cliente',
          'titularBoleto': isRespTitular ? 'Responsável' : 'Cliente',
          'TELEFONE': osClientData['WhatsApp'] || osClientData['TELEFONE'] || '',
          'CIDADE': resolvedLoja,
          'LOJA': resolvedLoja,
          'UNIDADE': resolvedLoja,
          'cidade': resolvedLoja,
          'unidade': resolvedLoja,
          'selectedCity': resolvedLoja,
          'PAGAMENTO_CONFERIDO': 'Não',
          'DUPLICATAS_GERADAS': false,
          'PARCELAS_JSON': isSecondary ? '[]' : JSON.stringify(orderItem.parcelas || primaryOrder.parcelas || []),
          'FINANCEIRO_UNIFICADO': isSecondary,
          'isSecondaryOS': isSecondary,
          'DIOPTRIA': `OD: ${orderItem.odEsf || ''}/${orderItem.odCil || ''} OE: ${orderItem.oeEsf || ''}/${orderItem.oeCil || ''} AD: ${orderItem.adicao || ''}`,
          'OD_ESF': orderItem.odEsf || '',
          'OD_CIL': orderItem.odCil || '',
          'OD_EIXO': orderItem.odEixo || '',
          'OD_DNP': orderItem.odDnp || '',
          'OD_ALT': orderItem.odAlt || '',
          'OD_DP': orderItem.odDp || '',
          'OD_OPA': orderItem.odOpa || '',
          'OE_ESF': orderItem.oeEsf || '',
          'OE_CIL': orderItem.oeCil || '',
          'OE_EIXO': orderItem.oeEixo || '',
          'OE_DNP': orderItem.oeDnp || '',
          'OE_ALT': orderItem.oeAlt || '',
          'OE_DP': orderItem.oeDp || '',
          'OE_OPA': orderItem.oeOpa || '',
          'OD_PERTO_ESF': orderItem.odPertoEsf || '',
          'OD_PERTO_CIL': orderItem.odPertoCil || '',
          'OD_PERTO_EIXO': orderItem.odPertoEixo || '',
          'OD_PERTO_DNP': orderItem.odPertoDnp || '',
          'OD_PERTO_ALT': orderItem.odPertoAlt || '',
          'OD_PERTO_DP': orderItem.odPertoDp || '',
          'OD_PERTO_OPA': orderItem.odPertoOpa || '',
          'OE_PERTO_ESF': orderItem.oePertoEsf || '',
          'OE_PERTO_CIL': orderItem.oePertoCil || '',
          'OE_PERTO_EIXO': orderItem.oePertoEixo || '',
          'OE_PERTO_DNP': orderItem.oePertoDnp || '',
          'OE_PERTO_ALT': orderItem.oePertoAlt || '',
          'OE_PERTO_DP': orderItem.oePertoDp || '',
          'OE_PERTO_OPA': orderItem.oePertoOpa || '',
          'ADICAO': orderItem.adicao || '',
          'PONTE_ARO': orderItem.ponteAro || '',
          'DIAGONAL_MAIOR': orderItem.diagonalMaior || '',
          'ALTURA_VERTICAL': orderItem.alturaVertical || '',
          'PONTE': orderItem.ponte || '',
          'ARO': orderItem.aro || '',
          'MEDICO': orderItem.medico || '',
          'VOUCHER': orderItem.voucher || primaryOrder.voucher || osData.voucher || clientSnapshot['VOUCHER'] || clientSnapshot['voucher'] || '',
          'voucher': orderItem.voucher || primaryOrder.voucher || osData.voucher || clientSnapshot['VOUCHER'] || clientSnapshot['voucher'] || '',
          'DESCONTO_VOUCHER': orderItem.descontoVoucher || primaryOrder.descontoVoucher || osData.descontoVoucher || clientSnapshot['DESCONTO_VOUCHER'] || '',
          'descontoVoucher': orderItem.descontoVoucher || primaryOrder.descontoVoucher || osData.descontoVoucher || clientSnapshot['DESCONTO_VOUCHER'] || '',
          'SUBTOTAL': isSecondary ? 0 : (orderItem.SUBTOTAL ?? orderItem.subtotal ?? primaryOrder.SUBTOTAL ?? primaryOrder.subtotal ?? osData.SUBTOTAL ?? osData.subtotal ?? 0),
          'subtotal': isSecondary ? 0 : (orderItem.SUBTOTAL ?? orderItem.subtotal ?? primaryOrder.SUBTOTAL ?? primaryOrder.subtotal ?? osData.SUBTOTAL ?? osData.subtotal ?? 0),
          'DESCONTO': isSecondary ? 0 : (orderItem.DESCONTO ?? orderItem.desconto ?? primaryOrder.DESCONTO ?? primaryOrder.desconto ?? osData.DESCONTO ?? osData.desconto ?? 0),
          'desconto': isSecondary ? 0 : (orderItem.DESCONTO ?? orderItem.desconto ?? primaryOrder.DESCONTO ?? primaryOrder.desconto ?? osData.DESCONTO ?? osData.desconto ?? 0),
          'DESCONTO_PERCENTUAL': isSecondary ? 0 : (orderItem.DESCONTO_PERCENTUAL ?? orderItem.descontoPercentual ?? primaryOrder.DESCONTO_PERCENTUAL ?? primaryOrder.descontoPercentual ?? osData.DESCONTO_PERCENTUAL ?? osData.descontoPercentual ?? 0),
          'descontoPercentual': isSecondary ? 0 : (orderItem.DESCONTO_PERCENTUAL ?? orderItem.descontoPercentual ?? primaryOrder.DESCONTO_PERCENTUAL ?? primaryOrder.descontoPercentual ?? osData.DESCONTO_PERCENTUAL ?? osData.descontoPercentual ?? 0),
          'TIPO_DESCONTO': isSecondary ? '' : (orderItem.TIPO_DESCONTO ?? orderItem.descontoTipo ?? primaryOrder.TIPO_DESCONTO ?? primaryOrder.descontoTipo ?? osData.TIPO_DESCONTO ?? ''),
          'tipo_desconto': isSecondary ? '' : (orderItem.TIPO_DESCONTO ?? orderItem.descontoTipo ?? primaryOrder.TIPO_DESCONTO ?? primaryOrder.descontoTipo ?? osData.TIPO_DESCONTO ?? ''),
          'isCortesia': isSecondary ? false : Boolean(orderItem.isCortesia ?? orderItem.CORTESIA ?? primaryOrder.isCortesia ?? primaryOrder.CORTESIA ?? osData.isCortesia ?? osData.CORTESIA),
          'CORTESIA': isSecondary ? false : Boolean(orderItem.isCortesia ?? orderItem.CORTESIA ?? primaryOrder.isCortesia ?? primaryOrder.CORTESIA ?? osData.isCortesia ?? osData.CORTESIA),
          'RECEITA_FOTO': orderItem.fotoReceita || orderItem.RECEITA_FOTO || primaryOrder.fotoReceita || primaryOrder.RECEITA_FOTO || osData.fotoReceita || osData.RECEITA_FOTO || clientSnapshot['Foto da Receita'] || clientSnapshot['RECEITA_FOTO'] || '',
          'FOTO_RECEITA': '',
          'Foto da Receita': '',
          'fotoReceita': '',
          'OBSERVACOES': itemObservacoes
        };

        // 🛡️ Busca se já existe uma venda desta OS registrada para atualizar em vez de duplicar
        const targetOSClean = String(itemOsNum || '').replace(/^#/, '').trim().toUpperCase();
        const existingSale = (idx === 0 && osSaleData) 
          ? osSaleData 
          : (salesData || []).find(s => {
              const sOS = String(s['OS DA VENDA'] || s.OS || s.VENDA_OS || '').replace(/^#/, '').trim().toUpperCase();
              return targetOSClean && sOS === targetOSClean;
            });

        if (idx === 0) {
          primaryExistingSale = existingSale;
        }

        if (existingSale && (onUpdateSale || onUpdateRow)) {
          if (onUpdateSale) onUpdateSale(existingSale, salePayload);
          else onUpdateRow('Registro_Vendas', existingSale, salePayload);
        } else {
          onAddSale(salePayload);
        }
      });

      // 🛡️ Fix 6: Se houver sinal / valor de entrada na OS, registrar no FLUXO_CAIXA respeitando o método de pagamento da Entrada
      const valorEntradaNum = parseCurrency(primaryEntradaStr);
      const numeroOS = primaryNumOS || 'OS';
      const targetOSCleanForCash = String(numeroOS).replace(/^#/, '').trim().toUpperCase();

      // 🛡️ Checa se já existe um movimento de caixa registrado (sinal ou venda PDV) para esta OS com este valor
      const fluxoCaixaList = data?.['FLUXO_CAIXA'] || [];
      const alreadyInCash = fluxoCaixaList.some(m => {
        if (!m) return false;
        if (primaryExistingSale?.id && (m.saleId === primaryExistingSale.id || m.sale_id === primaryExistingSale.id)) return true;
        const mOS = String(m.osNumero || m.OS || m.detalhes || m.motivo || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const cleanOS = String(targetOSCleanForCash || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const isMatchOS = cleanOS && cleanOS !== 'OS' && mOS.includes(cleanOS);
        const mVal = parseCurrency(m.valor || m.VALOR || 0);
        const isMatchVal = Math.abs(mVal - valorEntradaNum) < 0.01;
        const isMatchClient = isSameClient(osClientData, m) || (clientId && m.CLIENTE_ID === clientId);
        return (isMatchOS && isMatchVal) || (primaryExistingSale && isMatchVal && isMatchClient);
      });

      if (valorEntradaNum > 0 && onAddRow && !alreadyInCash && !primaryExistingSale && !osSaleData) {
        const numeroOS = primaryNumOS || 'OS';
        const rawEntradaMethod = String(resolvedFormaEntrada || primaryOrder.formasPagamento || osData.formasPagamento || 'DINHEIRO').toUpperCase();
        let cashMethod = 'DINHEIRO';
        if (rawEntradaMethod.includes('PIX')) cashMethod = 'PIX';
        else if (rawEntradaMethod.includes('DEBITO') || rawEntradaMethod.includes('DÉBITO')) cashMethod = 'DEBITO';
        else if (rawEntradaMethod.includes('CREDITO') || rawEntradaMethod.includes('CRÉDITO')) cashMethod = 'CREDITO';
        else if (rawEntradaMethod.includes('DINHEIRO')) cashMethod = 'DINHEIRO';
        const targetStore = resolveOSUnit({ numeroOS: String(numeroOS), unidade: saleCity }, osClientData) || saleCity;
        const nowIso = new Date().toISOString();
        const nowTimeStr = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const nowDateTimeStr = new Date().toLocaleString('pt-BR');
        const nowTimestamp = Date.now();

        onAddRow('FLUXO_CAIXA', {
          id: `mov_sinal_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
          saleId: `os_${numeroOS}`,
          osNumero: String(numeroOS),
          tipo: 'VENDA',
          dataHora: nowIso,
          timestamp: nowTimestamp,
          DATA_HORA: nowDateTimeStr,
          hora: nowTimeStr,
          HORA: nowTimeStr,
          data: todayStr,
          DATA: todayStr,
          unidade: targetStore,
          cidade: targetStore,
          operador: currentUser?.username || 'Caixa',
          valor: valorEntradaNum,
          formaPagamento: cashMethod,
          motivo: `Sinal OS #${numeroOS}`,
          detalhes: `Sinal/Entrada OS #${numeroOS} - ${clientName}${resolvedFormaEntrada ? ` (${resolvedFormaEntrada})` : ''}`,
          CLIENTE_ID: clientId,
          CLIENTE_CPF: clientCpf,
          CPF: clientCpf
        });
      }

      // 🎟️ Se houver voucher na OS, registrar o uso em VOUCHERS
      const usedVoucherCode = primaryOrder.voucher || osData.voucher || clientSnapshot['VOUCHER'] || clientSnapshot['voucher'];
      if (usedVoucherCode && onUpdateRow) {
        const vList = data?.['VOUCHERS'] || data?.VOUCHERS || [];
        const cleanUsed = String(usedVoucherCode).trim().toUpperCase();
        const baseUsed = cleanUsed.split(/[-_]/)[0].replace(/[^A-Z0-9]/gi, '');
        const matchedV = vList.find(v => {
          const c = String(v.CODIGO || v.codigo || v.Codigo || v.CUPOM || v.cupom || v.NOME || '').trim().toUpperCase();
          const cleanC = c.replace(/[^A-Z0-9]/gi, '');
          return cleanC === baseUsed || c === cleanUsed;
        });

        if (matchedV) {
          try {
            const currentUsed = parseInt(matchedV.QUANTIDADE_USADA || matchedV.quantidade_usada || 0, 10);
            const totalQtd = parseInt(matchedV.QUANTIDADE_TOTAL || matchedV.quantidade_total || 0, 10);
            const nextUsed = currentUsed + 1;
            const isEsgotado = totalQtd > 0 && nextUsed >= totalQtd;

            let existingHistory = [];
            try {
              const rawH = matchedV.HISTORICO_USO || matchedV.usos_json || matchedV.historico_uso;
              if (typeof rawH === 'string') existingHistory = JSON.parse(rawH);
              else if (Array.isArray(rawH)) existingHistory = rawH;
            } catch (e) {
              existingHistory = [];
            }
            if (!Array.isArray(existingHistory)) existingHistory = [];

            const newEntry = {
              cliente: clientSnapshot['Nome Completo'] || clientSnapshot['Nome'] || primaryOrder.cliente || 'Cliente',
              cpf: clientSnapshot['CPF / CNPJ'] || clientSnapshot['CPF'] || '',
              dataHora: new Date().toLocaleString('pt-BR'),
              os: primaryNumOS || 'OS',
              codigoGerado: usedVoucherCode,
              codigoUtilizado: usedVoucherCode,
              numeroSequencial: nextUsed,
              valorDesconto: parseCurrency(primaryOrder.descontoVoucher || osData.descontoVoucher || 0)
            };

            const updatedVoucher = {
              ...matchedV,
              QUANTIDADE_USADA: nextUsed,
              quantidade_usada: nextUsed,
              STATUS: isEsgotado ? 'Esgotado' : (matchedV.STATUS || matchedV.status || 'Ativo'),
              status: isEsgotado ? 'Esgotado' : (matchedV.STATUS || matchedV.status || 'Ativo'),
              HISTORICO_USO: JSON.stringify([...existingHistory, newEntry]),
              historico_uso: JSON.stringify([...existingHistory, newEntry]),
              usos_json: JSON.stringify([...existingHistory, newEntry])
            };
            onUpdateRow('VOUCHERS', matchedV, updatedVoucher);
          } catch (vErr) {
            console.warn('Aviso ao atualizar uso de voucher em ClientRegistration:', vErr);
          }
        }
      }
    }

    // Pequeno delay para garantir que o componente PrintableOS renderize antes de chamar o print
    setTimeout(() => {
      window.print();
      // Limpeza simultânea e coordenada após a conclusão do ciclo de impressão
      setTimeout(() => {
        setOsClientData(null);
        setOsSaleData(null);
        setOsDataForPrint(null);
      }, 1000);
    }, 300);
  };

  // 🛡️ Fix 4: Quitação de Parcela no Perfil do Cliente com Suporte a Data, Forma de Pagamento e Unidade
  const handleConfirmPayment = (paymentString, paymentOS, specificInvoice = null, options = {}) => {
    if (!profileClientData) return;
    
    const amountPaid = parseCurrency(paymentString);
    if (amountPaid <= 0) return;

    // Suporte flexível a objeto de opções ou booleano legado settleCountInCash
    const opts = typeof options === 'boolean' 
      ? { countInCash: options } 
      : (options && typeof options === 'object' ? options : {});

    const clientId = profileClientData.id || profileClientData['_id'] || '';
    const clientCpf = String(profileClientData['CPF / CNPJ'] || profileClientData['CPF'] || '').trim();
    const clientName = profileClientData['Nome Completo'] || profileClientData['NOME'] || 'Cliente';
    const isInvOpenForPayment = (conta) => {
      const st = String(conta?.STATUS || conta?.status || 'Pendente').trim().toLowerCase();
      return !['recebido', 'pago', 'liquidado', 'cancelado', 'reparcelado', 'substituido'].includes(st);
    };
    const nowL = new Date();
    const todayLocalIso = `${nowL.getFullYear()}-${String(nowL.getMonth() + 1).padStart(2, '0')}-${String(nowL.getDate()).padStart(2, '0')}`;
    const todayStr = nowL.toLocaleDateString('pt-BR');
    const todayIso = todayLocalIso;

    // Resolução robusta da Data do Pagamento
    const rawPaymentDate = opts.paymentDate;
    const targetDateIso = rawPaymentDate
      ? (rawPaymentDate.includes('/') ? rawPaymentDate.split('/').reverse().join('-') : rawPaymentDate.slice(0, 10))
      : todayIso;
    const targetDateStr = targetDateIso.includes('-')
      ? targetDateIso.split('-').reverse().join('/')
      : (rawPaymentDate || todayStr);
    const nowTimeStr = `${String(nowL.getHours()).padStart(2, '0')}:${String(nowL.getMinutes()).padStart(2, '0')}`;
    const [py, pm, pd] = targetDateIso.split('-').map(Number);
    const payDateObj = new Date(py || nowL.getFullYear(), (pm || (nowL.getMonth() + 1)) - 1, pd || nowL.getDate(), nowL.getHours(), nowL.getMinutes(), 0);

    const paymentMethod = opts.paymentMethod || 'Dinheiro';
    const countInCash = opts.countInCash !== undefined ? opts.countInCash : true;

    // Resolução inteligente da Unidade (Prioriza prefixo da OS e registro)
    const osClean = String(paymentOS || specificInvoice?.VENDA_OS || specificInvoice?.OS || '').trim();
    const clientCity = resolveOSUnit({ numeroOS: osClean }, profileClientData)
      || profileClientData['Cidade'] 
      || (currentUser?.role === 'vendedor' ? (currentUser.city || currentUser.assignedStore) : null) 
      || 'Cajati';

    let settledInstallmentId = specificInvoice?.id || '';
    let localNextReceber = Array.isArray(receberData) ? [...receberData] : [];

    // 1. Quitação no ERP (CONTAS_RECEBER)
    if (specificInvoice && (onUpdateRow || onAddRow)) {
      const isSyntheticInvoice = String(specificInvoice.id || '').startsWith('boleto_profile_');
      const paidPayload = {
        ...specificInvoice,
        id: isSyntheticInvoice ? `rec_${Date.now()}_${Math.random().toString(36).substr(2, 5)}` : specificInvoice.id,
        STATUS: 'Recebido',
        status: 'Recebido',
        DATA_RECEBIMENTO: targetDateIso,
        DATA_PAGAMENTO: targetDateIso,
        FORMA_PAGAMENTO: paymentMethod,
        MEIO_PAGAMENTO: paymentMethod
      };
      settledInstallmentId = paidPayload.id || '';
      if (isSyntheticInvoice && onAddRow) {
        onAddRow('CONTAS_RECEBER', paidPayload);
        localNextReceber.push(paidPayload);
      } else if (onUpdateRow) {
        onUpdateRow('CONTAS_RECEBER', specificInvoice, paidPayload);
        localNextReceber = localNextReceber.map(r => (r === specificInvoice || (specificInvoice.id && r?.id === specificInvoice.id)) ? paidPayload : r);
      }
    } else if (receberData && receberData.length > 0 && onUpdateRow) {
      // Quitação sequencial inteligente: busca duplicatas realmente em aberto do cliente (exclui canceladas/reparceladas/pagas)
      const clientInvoices = receberData.filter(conta =>
        isSameClient(profileClientData, conta) && isInvOpenForPayment(conta)
      );

      // Se o usuário selecionou uma OS, prioriza parcelas vinculadas a essa OS
      if (osClean && osClean !== '—') {
        const osFilter = osClean.toLowerCase();
        clientInvoices.sort((a, b) => {
          const osA = String(a.VENDA_OS || a.OS || '').toLowerCase();
          const osB = String(b.VENDA_OS || b.OS || '').toLowerCase();
          if (osA === osFilter && osB !== osFilter) return -1;
          if (osB === osFilter && osA !== osFilter) return 1;
          const dA = new Date(a.DATA_VENCIMENTO || 0);
          const dB = new Date(b.DATA_VENCIMENTO || 0);
          return dA - dB;
        });
      } else {
        clientInvoices.sort((a, b) => {
          const dA = new Date(a.DATA_VENCIMENTO || 0);
          const dB = new Date(b.DATA_VENCIMENTO || 0);
          return dA - dB;
        });
      }

      let remainingToSettle = amountPaid;
      for (const conta of clientInvoices) {
        if (remainingToSettle <= 0) break;
        const contaVal = parseCurrency(conta.VALOR || conta.valor);
        if (remainingToSettle >= contaVal) {
          const paidRow = {
            ...conta,
            STATUS: 'Recebido',
            status: 'Recebido',
            DATA_RECEBIMENTO: targetDateIso,
            DATA_PAGAMENTO: targetDateIso,
            FORMA_PAGAMENTO: paymentMethod,
            MEIO_PAGAMENTO: paymentMethod
          };
          if (!settledInstallmentId) settledInstallmentId = conta.id || '';
          onUpdateRow('CONTAS_RECEBER', conta, paidRow);
          localNextReceber = localNextReceber.map(r => (r === conta || (conta.id && r?.id === conta.id)) ? paidRow : r);
          remainingToSettle -= contaVal;
        } else {
          // Pagamento parcial: abate o saldo da parcela
          const novoSaldo = Math.max(0, contaVal - remainingToSettle);
          const partialRow = {
            ...conta,
            VALOR: novoSaldo.toFixed(2).replace('.', ','),
            OBSERVACOES: `${conta.OBSERVACOES || ''} (Abatido R$ ${remainingToSettle.toFixed(2).replace('.', ',')} via ${paymentMethod} em ${targetDateStr})`.trim()
          };
          onUpdateRow('CONTAS_RECEBER', conta, partialRow);
          localNextReceber = localNextReceber.map(r => (r === conta || (conta.id && r?.id === conta.id)) ? partialRow : r);
          remainingToSettle = 0;
        }
      }
    }

    // 2. Registrar Entrada de Dinheiro no FLUXO_CAIXA com todos os aliases temporais + installmentId
    const respNome = (profileClientData['Responsável Nome'] || profileClientData['responsavelNome'] || '').trim();
    const effectiveClientDisplay = respNome && respNome.toLowerCase() !== clientName.toLowerCase()
      ? `${clientName} (Resp: ${respNome})`
      : clientName;

    if (countInCash && onAddRow) {
      onAddRow('FLUXO_CAIXA', {
        id: `mov_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        installmentId: settledInstallmentId,
        parcelaId: settledInstallmentId,
        tipo: 'RECEBIMENTO',
        dataHora: payDateObj.toISOString(),
        DATA_HORA: `${targetDateStr} às ${nowTimeStr}`,
        timestamp: payDateObj.getTime(),
        data: targetDateStr,
        DATA: targetDateStr,
        hora: nowTimeStr,
        HORA: nowTimeStr,
        unidade: clientCity,
        CIDADE: clientCity,
        LOJA: clientCity,
        UNIDADE: clientCity,
        operador: currentUser?.username || 'Caixa',
        valor: amountPaid,
        formaPagamento: paymentMethod,
        motivo: `Recebimento Boleto - ${effectiveClientDisplay}`,
        detalhes: osClean ? `OS #${osClean}` : (specificInvoice ? `Parcela ${specificInvoice.DOCUMENTO || specificInvoice.DESCRICAO || ''}` : 'Recebimento de Débito'),
        cliente: effectiveClientDisplay,
        CLIENTE: effectiveClientDisplay,
        responsavelNome: respNome || '',
        osNumero: osClean || '',
        CLIENTE_ID: clientId,
        CLIENTE_CPF: clientCpf,
        CPF: clientCpf
      });
    }

    // 3. Atualizar Ficha do Cliente (CLIENTES_CADASTRADOS) recalculando dívida, status e próximo vencimento reais
    const remainingOpenClientInvoices = localNextReceber.filter(r => isSameClient(profileClientData, r) && isInvOpenForPayment(r));
    const hasErpInvoices = localNextReceber.some(r => isSameClient(profileClientData, r));
    const currentDebt = parseCurrency(profileClientData['Valor Devido']);
    const newDebt = hasErpInvoices
      ? remainingOpenClientInvoices.reduce((acc, r) => acc + parseCurrency(r.VALOR || r.valor || 0), 0)
      : Math.max(0, currentDebt - amountPaid);
    const stillHasOverdue = remainingOpenClientInvoices.some(r => {
      const dRaw = String(r.DATA_VENCIMENTO || r['DATA VENCIMENTO'] || r.VENCIMENTO || '').trim();
      const dIso = /^\d{2}\/\d{2}\/\d{4}$/.test(dRaw) ? dRaw.split('/').reverse().join('-') : dRaw.slice(0, 10);
      return dIso && dIso < todayIso;
    });
    const nextDueSorted = remainingOpenClientInvoices
      .map(r => {
        const dRaw = String(r.DATA_VENCIMENTO || r['DATA VENCIMENTO'] || r.VENCIMENTO || '').trim();
        return /^\d{2}\/\d{2}\/\d{4}$/.test(dRaw) ? dRaw.split('/').reverse().join('-') : dRaw.slice(0, 10);
      })
      .filter(Boolean)
      .sort();
    const newStatus = newDebt <= 0 ? 'Em dia' : (stillHasOverdue ? 'Inadimplente' : 'Pendente');

    const updatedClient = {
      ...profileClientData,
      'Valor Devido': newDebt.toFixed(2).replace('.', ','),
      'Status de Pagamento': newStatus,
      'Data de Vencimento': nextDueSorted[0] || (newDebt <= 0 ? '' : (profileClientData['Data de Vencimento'] || ''))
    };

    if (onUpdateClient) {
      onUpdateClient({ oldRow: profileClientData, newRow: updatedClient });
    } else if (onUpdateRow) {
      onUpdateRow('CLIENTES_CADASTRADOS', profileClientData, updatedClient);
    }
    setProfileClientData(updatedClient);

    // 🛡️ Saneamento Forense: Recibos de pagamento de parcelas NÃO devem ser inseridos em Registro_Vendas
    // (isso criava vendas fantasmas e inflava faturamento). O recebimento já está devidamente registrado em FLUXO_CAIXA e CONTAS_RECEBER.
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }} 
      animate={{ opacity: 1, y: 0 }} 
      className="max-w-[1400px] mx-auto"
    >
      {/* Barra Superior Profissional SaaS (Clean & Enterprise) */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 bg-slate-900/90 border border-slate-800 p-3.5 sm:p-5 rounded-2xl shadow-xl backdrop-blur-md">
        <div className="flex items-center gap-3.5">
          <button 
            onClick={onBack}
            className="p-2.5 bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/60 transition-all rounded-xl text-slate-300 hover:text-white shrink-0"
            title="Voltar"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-white uppercase">Gestão de Clientes &amp; Financeiro</h2>
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-md">
                ERP Sincronizado
              </span>
            </div>
            <p className="text-slate-400 text-xs mt-0.5">Base cadastral, contas a receber e histórico integrado da Yasmin Ótica.</p>
          </div>
        </div>

        {!isAdding && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            {/* Tabs de Filtro */}
            <div className="flex overflow-x-auto erp-scroll bg-slate-950 p-1 rounded-xl border border-slate-800 shrink-0">
              <button 
                onClick={() => setActiveTab('todos')} 
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 ${
                  activeTab === 'todos' 
                    ? 'bg-slate-800 text-white shadow-sm' 
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Todos ({financialSummary.totalClientes})
              </button>
              <button 
                onClick={() => setActiveTab('em-dia')} 
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 ${
                  activeTab === 'em-dia' 
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' 
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <CheckCircle2 size={13} className="text-emerald-400" />
                Em Dia ({financialSummary.emDiaCount})
              </button>
              <button 
                onClick={() => setActiveTab('inadimplentes')} 
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 ${
                  activeTab === 'inadimplentes' 
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30' 
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <AlertTriangle size={13} className="text-rose-400" />
                Em Aberto ({financialSummary.inadimplentesCount})
              </button>
            </div>

            <button
              onClick={() => {
                resetClientForm(userCity || '');
                setIsAdding(true);
              }}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl font-bold transition-all shadow-md shadow-sky-600/20 text-xs shrink-0"
            >
              <PlusCircle size={15} /> Novo Cliente
            </button>
          </div>
        )}
      </div>

      {/* KPI Cards Financeiros (Visíveis na listagem) */}
      {!isAdding && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5 mb-6">
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total de Clientes</p>
              <p className="text-2xl font-bold text-white tracking-tight mt-0.5">{financialSummary.totalClientes}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-slate-800/80 border border-slate-700/60 flex items-center justify-center text-slate-300">
              <Users size={18} />
            </div>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">Clientes Em Dia</p>
              <p className="text-2xl font-bold text-emerald-400 tracking-tight mt-0.5">{financialSummary.emDiaCount}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <CheckCircle2 size={18} />
            </div>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-400">Em Aberto / Débito</p>
              <p className="text-2xl font-bold text-rose-400 tracking-tight mt-0.5">{financialSummary.inadimplentesCount}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
              <AlertTriangle size={18} />
            </div>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400">Total a Receber Aberto</p>
              <p className="text-xl font-bold font-mono text-amber-300 tracking-tight mt-0.5">
                R$ {financialSummary.totalAReceber.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
              <DollarSign size={18} />
            </div>
          </div>
        </div>
      )}

      <AnimatePresence mode="wait">
        {!isAdding ? (
          <motion.div 
            key="table"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xl"
          >
            {filteredData.length > 0 ? (
              <>
                <p className="text-slate-400 text-xs font-bold uppercase tracking-wider mb-4 flex items-center gap-2">
                  <Users size={14} className="text-sky-400"/> Clientes Cadastrados · {filteredData.length} registros
                </p>
                {/* Reutilizando a tabela do dashboard para listar os clientes */}
                <DataTable 
                  sheetName="CLIENTES_CADASTRADOS" 
                  rows={filteredData} 
                  onEditRow={(row) => handleStartEditClient(row)}
                  onGenerateOS={handleOpenOSModal} 
                  onViewProfile={setProfileClientData}
                  currentUser={currentUser}
                  onDeleteRow={onDeleteClient ? (sheet, row) => onDeleteClient(row) : null}
                />
              </>
            ) : (
              <div className="text-center py-20">
                <Users size={48} className="text-slate-600 mx-auto mb-4" />
                <h3 className="text-xl font-bold text-white mb-2">Nenhum cliente encontrado</h3>
                <p className="text-slate-400 mb-6">Não há clientes registrados na base com este filtro.</p>
                <button
                  onClick={() => {
                    resetClientForm(userCity || '');
                    setIsAdding(true);
                  }}
                  className="px-6 py-3 bg-white/5 hover:bg-white/10 text-white border border-white/10 rounded-xl font-bold transition-all"
                >
                  Cadastrar Novo Cliente
                </button>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div 
            key="form"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            className="bg-slate-900/95 border border-slate-800 p-4 sm:p-8 rounded-2xl shadow-2xl relative max-w-4xl mx-auto"
          >
            {success ? (
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }} 
                animate={{ scale: 1, opacity: 1 }} 
                className="flex flex-col items-center justify-center py-20 text-center z-10 relative"
              >
                <motion.div 
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 200, damping: 20 }}
                  className="w-20 h-20 bg-emerald-500/20 rounded-full flex items-center justify-center mb-6"
                >
                  <CheckCircle size={40} className="text-emerald-400" />
                </motion.div>
                <h3 className="text-2xl font-black text-white mb-2">{editingClientData ? 'Cadastro Atualizado!' : 'Cliente Cadastrado!'}</h3>
                <p className="text-slate-400 max-w-md mx-auto">{editingClientData ? 'As informações do cliente foram salvas com sucesso.' : 'O cliente foi adicionado com sucesso e já consta na sua tabela de registros.'}</p>
              </motion.div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="relative z-10 space-y-6">
                <datalist id="yasmin-cidades-list">
                  <option value="Cajati" />
                  <option value="Registro" />
                  <option value="Jacupiranga" />
                  <option value="Venda Externa" />
                  <option value="Barra do Turvo" />
                  <option value="Eldorado" />
                  <option value="Pariquera-Açu" />
                  <option value="Cananéia" />
                  <option value="Iguape" />
                  <option value="Sete Barras" />
                </datalist>
                {editingClientData && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-gradient-to-r from-sky-500/15 via-slate-900 to-indigo-950/40 border border-sky-500/30 text-sky-300">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-500/30 flex items-center justify-center text-sky-400 font-black shrink-0">
                        <Edit2 size={18} />
                      </div>
                      <div>
                        <h4 className="font-black text-white text-sm flex items-center gap-2">
                          Editando Cadastro do Cliente
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 font-bold border border-sky-500/30">MODO EDIÇÃO</span>
                        </h4>
                        <p className="text-xs text-slate-300 mt-0.5">
                          Alterando dados de: <strong className="text-sky-400">{editingClientData['Nome Completo'] || editingClientData['NOME'] || 'Cliente'}</strong>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        resetClientForm(userCity || '');
                        setIsAdding(false);
                      }}
                      className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-slate-300 hover:text-white transition-all border border-white/10 flex items-center gap-1.5 self-start sm:self-auto"
                    >
                      <ArrowLeft size={14} /> Voltar para a Lista
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  
                  {/* ─── SEÇÃO 1: DADOS PESSOAIS DO CLIENTE ─── */}
                  <div className="md:col-span-2 flex items-center justify-between border-b border-white/10 pb-2.5">
                    <h4 className="text-sm font-black uppercase tracking-widest text-slate-200 flex items-center gap-2">
                      <span className="w-7 h-7 rounded-lg bg-sky-500/20 text-sky-400 flex items-center justify-center border border-sky-500/30">
                        <User size={15} />
                      </span>
                      1. Informações Pessoais do Cliente
                    </h4>
                    <span className="text-[10px] font-bold text-sky-400 bg-sky-500/10 px-2.5 py-0.5 rounded-full border border-sky-500/20">
                      Identificação Principal
                    </span>
                  </div>

                  {/* Nome */}
                  <div className="space-y-2 md:col-span-2">
                    <label className="text-xs font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1.5">
                      <User size={13} className="text-sky-400" /> Nome Completo do Cliente
                    </label>
                    <input 
                      type="text" 
                      name="Nome Completo"
                      required
                      value={formData['Nome Completo']}
                      onChange={handleChange}
                      placeholder="Ex: Yasmin Oliveira"
                      className={`w-full bg-black/40 border rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 transition-all ${
                        duplicateNameError ? 'border-amber-500/80 focus:ring-amber-500/50' : 'border-white/10 focus:ring-sky-500/50'
                      }`}
                    />
                    {duplicateNameError && (
                      <div className="flex items-center gap-1.5 text-amber-400 bg-amber-500/10 border border-amber-500/30 px-3 py-2 rounded-xl text-xs font-bold mt-1">
                        <AlertTriangle size={14} className="shrink-0" />
                        <span>{duplicateNameError}</span>
                      </div>
                    )}
                  </div>

                  {/* Data de Nascimento */}
                  <div className="space-y-2">
                    <label className="text-xs font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1.5">
                      <Calendar size={13} className="text-sky-400" /> Data de Nascimento
                    </label>
                    <input 
                      type="date" 
                      name="Data de Nascimento"
                      min="1900-01-01"
                      max="2100-12-31"
                      value={formData['Data de Nascimento']}
                      onChange={handleChange}
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all"
                    />
                  </div>

                  {/* Documento CPF */}
                  <div className="space-y-2">
                    <label className="text-xs font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1.5">
                      <CreditCard size={13} className="text-indigo-400" /> CPF / CNPJ
                    </label>
                    <input 
                      type="text" 
                      name="CPF / CNPJ"
                      value={formData['CPF / CNPJ']}
                      onChange={handleChange}
                      onBlur={(e) => {
                        const val = e.target.value;
                        setCpfError(isValidCpfCnpj(val) ? '' : 'CPF/CNPJ Incorreto');
                      }}
                      placeholder="000.000.000-00"
                      className={`w-full bg-black/40 border rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 transition-all ${
                        duplicateCpfError || cpfError ? 'border-amber-500/80 focus:ring-amber-500/50' : 'border-white/10 focus:ring-indigo-500/50'
                      }`}
                    />
                    {cpfError && <p className="text-red-500 text-xs ml-1 font-bold">{cpfError}</p>}
                    {duplicateCpfError && (
                      <div className="flex items-center gap-1.5 text-amber-400 bg-amber-500/10 border border-amber-500/30 px-3 py-2 rounded-xl text-xs font-bold mt-1">
                        <AlertTriangle size={14} className="shrink-0" />
                        <span>{duplicateCpfError}</span>
                      </div>
                    )}
                  </div>

                  {/* RG */}
                  <div className="space-y-2">
                    <label className="text-xs font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1.5">
                      <FileText size={13} className="text-indigo-400" /> RG
                    </label>
                    <input 
                      type="text" 
                      name="RG"
                      value={formData['RG']}
                      onChange={handleChange}
                      placeholder="00.000.000-0"
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all"
                    />
                  </div>

                  {/* Anexo: Foto do Documento do Cliente (RG / CPF / CNH) */}
                  <div className="md:col-span-2 pt-1">
                    <DocumentAttachmentInput
                      label="Foto do Documento do Cliente (RG / CPF / CNH)"
                      helperText="Anexe foto legível da frente e verso do RG, CPF ou CNH do cliente"
                      value={formData['Foto Documento Cliente']}
                      onChange={(val) => setFormData(prev => ({ ...prev, 'Foto Documento Cliente': val }))}
                      accentColor="indigo"
                      clientName={formData['Nome Completo'] || ''}
                    />
                  </div>

                  {/* Anexo: Foto / PDF da Receita Médica */}
                  <div className="md:col-span-2 pt-1">
                    <DocumentAttachmentInput
                      label="Foto / PDF da Receita Médica"
                      helperText="Anexe a foto ou PDF da receita oftalmológica do cliente"
                      value={formData['Foto da Receita']}
                      onChange={(val) => setFormData(prev => ({ ...prev, 'Foto da Receita': val }))}
                      accentColor="amber"
                      clientName={formData['Nome Completo'] || ''}
                    />
                  </div>

                  {/* Telefone WhatsApp */}
                  <div className="space-y-2">
                    <label className="text-xs font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1.5">
                      <Phone size={13} className="text-emerald-400" /> WhatsApp Principal <span className="text-rose-400">*</span>
                    </label>
                    <input 
                      type="text" 
                      name="WhatsApp"
                      required
                      value={formData['WhatsApp']}
                      onChange={handleChange}
                      placeholder="(00) 00000-0000"
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all"
                    />
                  </div>

                  {/* Referência 1 com Nome, Telefone e Parentesco */}
                  <div className="space-y-2 p-3.5 rounded-2xl bg-white/[0.03] border border-white/10">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black uppercase tracking-widest text-slate-300 ml-1 flex items-center gap-1.5">
                        <PhoneCall size={13} className="text-teal-400" /> Referência 1
                      </label>
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Contato Pessoal</span>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                        Nome da Pessoa de Referência 1
                      </label>
                      <input 
                        type="text" 
                        name="Nome Referência 1"
                        value={formData['Nome Referência 1'] || ''}
                        onChange={handleChange}
                        placeholder="Ex: Maria Silva (Mãe, Irmão, etc.)"
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                      <div className="sm:col-span-7">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                          Telefone / WhatsApp
                        </label>
                        <input 
                          type="text" 
                          name="Referência 1"
                          value={formData['Referência 1']}
                          onChange={handleChange}
                          placeholder="(00) 00000-0000"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all"
                        />
                      </div>
                      <div className="sm:col-span-5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                          Parentesco
                        </label>
                        <select
                          name="Parentesco Ref. 1"
                          value={formData['Parentesco Ref. 1'] || ''}
                          onChange={handleChange}
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all text-xs font-semibold"
                        >
                          <option value="">De quem é?</option>
                          <option value="Mãe">👩 Mãe</option>
                          <option value="Pai">👨 Pai</option>
                          <option value="Esposo(a)">💍 Esposo(a)</option>
                          <option value="Filho(a)">👶 Filho(a)</option>
                          <option value="Irmão/Irmã">👫 Irmão/Irmã</option>
                          <option value="Avô/Avó">👵 Avô/Avó</option>
                          <option value="Tio(a)">🧑‍🤝‍🧑 Tio(a)</option>
                          <option value="Primo(a)">👥 Primo(a)</option>
                          <option value="Namorado(a)">❤️ Namorado(a)</option>
                          <option value="Amigo(a)">🤝 Amigo(a)</option>
                          <option value="Vizinho(a)">🏘️ Vizinho(a)</option>
                          <option value="Trabalho">💼 Trabalho</option>
                          <option value="Outro">📌 Outro</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Referência 2 com Nome, Telefone e Parentesco */}
                  <div className="space-y-2 p-3.5 rounded-2xl bg-white/[0.03] border border-white/10">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black uppercase tracking-widest text-slate-300 ml-1 flex items-center gap-1.5">
                        <PhoneCall size={13} className="text-teal-400" /> Referência 2
                      </label>
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Contato Pessoal</span>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                        Nome da Pessoa de Referência 2
                      </label>
                      <input 
                        type="text" 
                        name="Nome Referência 2"
                        value={formData['Nome Referência 2'] || ''}
                        onChange={handleChange}
                        placeholder="Ex: João Santos (Pai, Amigo, etc.)"
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                      <div className="sm:col-span-7">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                          Telefone / WhatsApp
                        </label>
                        <input 
                          type="text" 
                          name="Referência 2"
                          value={formData['Referência 2']}
                          onChange={handleChange}
                          placeholder="(00) 00000-0000"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all"
                        />
                      </div>
                      <div className="sm:col-span-5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                          Parentesco
                        </label>
                        <select
                          name="Parentesco Ref. 2"
                          value={formData['Parentesco Ref. 2'] || ''}
                          onChange={handleChange}
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all text-xs font-semibold"
                        >
                          <option value="">De quem é?</option>
                          <option value="Mãe">👩 Mãe</option>
                          <option value="Pai">👨 Pai</option>
                          <option value="Esposo(a)">💍 Esposo(a)</option>
                          <option value="Filho(a)">👶 Filho(a)</option>
                          <option value="Irmão/Irmã">👫 Irmão/Irmã</option>
                          <option value="Avô/Avó">👵 Avô/Avó</option>
                          <option value="Tio(a)">🧑‍🤝‍🧑 Tio(a)</option>
                          <option value="Primo(a)">👥 Primo(a)</option>
                          <option value="Namorado(a)">❤️ Namorado(a)</option>
                          <option value="Amigo(a)">🤝 Amigo(a)</option>
                          <option value="Vizinho(a)">🏘️ Vizinho(a)</option>
                          <option value="Trabalho">💼 Trabalho</option>
                          <option value="Outro">📌 Outro</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Email */}
                  <div className="space-y-2 md:col-span-2">
                    <label className="text-xs font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1.5">
                      <Mail size={13} className="text-amber-400" /> E-mail
                    </label>
                    <input 
                      type="text" 
                      inputMode="email"
                      name="E-mail"
                      value={formData['E-mail']}
                      onChange={handleChange}
                      placeholder="cliente@email.com"
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-500/50 transition-all"
                    />
                  </div>

                  {/* Redes Sociais */}
                  <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* Instagram */}
                    <div className="space-y-2">
                      <label className="text-xs font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1.5">
                        <Sparkles size={13} className="text-pink-400" /> Instagram
                      </label>
                      <input 
                        type="text" 
                        name="Instagram"
                        value={formData['Instagram']}
                        onChange={handleChange}
                        placeholder="@usuario"
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-pink-500/50 transition-all"
                      />
                    </div>

                    {/* Facebook */}
                    <div className="space-y-2">
                      <label className="text-xs font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1.5">
                        <Users size={13} className="text-blue-400" /> Facebook
                      </label>
                      <input 
                        type="text" 
                        name="Facebook"
                        value={formData['Facebook']}
                        onChange={handleChange}
                        placeholder="Nome ou link"
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all"
                      />
                    </div>

                    {/* TikTok */}
                    <div className="space-y-2">
                      <label className="text-xs font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1.5">
                        <Activity size={13} className="text-rose-400" /> TikTok
                      </label>
                      <input 
                        type="text" 
                        name="TikTok"
                        value={formData['TikTok']}
                        onChange={handleChange}
                        placeholder="@usuario"
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-rose-400/50 transition-all"
                      />
                    </div>
                  </div>

                  {/* ─── SEÇÃO 2: ENDEREÇO DO CLIENTE (IMEDIATAMENTE APÓS OS DADOS DO CLIENTE) ─── */}
                  <div className="space-y-3 md:col-span-2 pt-4 border-t border-white/10 mt-2">
                    <div className="flex items-center justify-between border-b border-white/5 pb-2">
                      <h4 className="text-sm font-black uppercase tracking-widest text-slate-200 flex items-center gap-2">
                        <span className="w-7 h-7 rounded-lg bg-violet-500/20 text-violet-400 flex items-center justify-center border border-violet-500/30">
                          <MapPin size={15} />
                        </span>
                        2. Endereço Residencial do Cliente
                      </h4>
                      <span className="text-[10px] font-bold text-violet-400 bg-violet-500/10 px-2.5 py-0.5 rounded-full border border-violet-500/20">
                        Localização
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-1">
                      {/* CEP */}
                      <div className="space-y-2 md:col-span-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                          <Compass size={11} className="text-violet-400" /> CEP
                        </label>
                        <input 
                          type="text" 
                          name="CEP"
                          value={formData['CEP']}
                          onChange={handleChange}
                          placeholder="00000-000"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-violet-500/50 transition-all"
                        />
                      </div>
                      {/* Rua */}
                      <div className="space-y-2 md:col-span-3">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                          <MapPin size={11} className="text-violet-400" /> Rua / Avenida
                        </label>
                        <input 
                          type="text" 
                          name="Rua"
                          value={formData['Rua']}
                          onChange={handleChange}
                          placeholder="Rua / Avenida do Cliente"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-violet-500/50 transition-all"
                        />
                      </div>
                      {/* Número */}
                      <div className="space-y-2 md:col-span-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                          <Hash size={11} className="text-violet-400" /> Número
                        </label>
                        <input 
                          type="text" 
                          name="Número"
                          value={formData['Número']}
                          onChange={handleChange}
                          placeholder="Nº"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-violet-500/50 transition-all"
                        />
                      </div>
                      {/* Bairro */}
                      <div className="space-y-2 md:col-span-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                          <Home size={11} className="text-violet-400" /> Bairro
                        </label>
                        <input 
                          type="text" 
                          name="Bairro"
                          value={formData['Bairro']}
                          onChange={handleChange}
                          placeholder="Bairro"
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-violet-500/50 transition-all"
                        />
                      </div>
                      {/* Cidade */}
                      <div className="space-y-2 md:col-span-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                          <Building2 size={11} className="text-violet-400" /> Cidade
                        </label>
                        <input 
                          type="text" 
                          list="yasmin-cidades-list"
                          name="Cidade"
                          value={formData['Cidade']}
                          onChange={handleChange}
                          placeholder="Cajati, Registro, Jacupiranga..."
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-violet-500/50 transition-all"
                        />
                      </div>
                      {/* Estado */}
                      <div className="space-y-2 md:col-span-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                          <MapIcon size={11} className="text-violet-400" /> Estado (UF)
                        </label>
                        <input 
                          type="text" 
                          name="Estado"
                          value={formData['Estado']}
                          onChange={handleChange}
                          placeholder="UF"
                          maxLength={2}
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-violet-500/50 transition-all uppercase"
                        />
                      </div>

                      {/* Anexo: Foto do Comprovante de Residência do Cliente */}
                      <div className="md:col-span-4 pt-1">
                        <DocumentAttachmentInput
                          label="Foto do Comprovante de Endereço / Residência do Cliente"
                          helperText="Conta recente de luz, água, internet, gás ou extrato com endereço do cliente"
                          value={formData['Foto Comprovante Residência Cliente']}
                          onChange={(val) => setFormData(prev => ({ ...prev, 'Foto Comprovante Residência Cliente': val }))}
                          accentColor="violet"
                          clientName={formData['Nome Completo'] || ''}
                        />
                      </div>
                    </div>
                  </div>

                  {/* ─── SEÇÃO 3: CADASTRO DE RESPONSÁVEL ─── */}
                  <div className="space-y-4 md:col-span-2 pt-4 border-t border-white/10 mt-2">
                    <div className="flex items-center justify-between border-b border-white/5 pb-2">
                      <h4 className="text-sm font-black uppercase tracking-widest text-slate-200 flex items-center gap-2">
                        <span className="w-7 h-7 rounded-lg bg-sky-500/20 text-sky-400 flex items-center justify-center border border-sky-500/30">
                          <UserCheck size={15} />
                        </span>
                        3. Cadastro de Responsável (Opcional)
                      </h4>
                      <span className="text-[10px] font-bold text-sky-400 bg-sky-500/10 px-2.5 py-0.5 rounded-full border border-sky-500/20">
                        Pais / Tutores / Avalistas
                      </span>
                    </div>

                    {/* Barra de Busca e Auto-Preenchimento de Responsável */}
                    <div className="relative bg-slate-900/90 border border-sky-500/30 rounded-2xl p-3.5 shadow-xl space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-black uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                          <Search size={13} className="text-sky-400" />
                          Buscar e Vincular Responsável já Cadastrado
                        </label>
                        {formData['Responsável Nome'] && (
                          <button
                            type="button"
                            onClick={handleClearResponsible}
                            className="text-[11px] font-bold text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 px-2.5 py-1 rounded-lg border border-red-500/20 transition-all flex items-center gap-1"
                            title="Limpar todos os dados do responsável"
                          >
                            <X size={12} /> Limpar Dados do Responsável
                          </button>
                        )}
                      </div>

                      <div className="relative">
                        <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sky-400/70" />
                        <input
                          type="text"
                          value={respSearchQuery}
                          onChange={(e) => {
                            setRespSearchQuery(e.target.value);
                            setIsRespSearchOpen(true);
                          }}
                          onFocus={() => setIsRespSearchOpen(true)}
                          placeholder="Digite nome, CPF ou WhatsApp de um cliente ou responsável cadastrado..."
                          className="w-full bg-black/60 border border-sky-500/30 hover:border-sky-500/50 rounded-xl pl-10 pr-9 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all"
                        />
                        {respSearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setRespSearchQuery('');
                              setIsRespSearchOpen(false);
                            }}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>

                      {/* Dropdown de Resultados da Busca */}
                      {isRespSearchOpen && respSearchQuery.trim().length >= 2 && (
                        <div className="absolute z-50 left-3.5 right-3.5 top-full mt-1 max-h-64 overflow-y-auto bg-slate-950 border border-sky-500/40 rounded-xl shadow-2xl divide-y divide-white/5">
                          {filteredResponsibles.length > 0 ? (
                            filteredResponsibles.map((resp, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => handleSelectResponsible(resp)}
                                className="w-full text-left p-3 hover:bg-sky-500/15 flex items-center justify-between gap-3 transition-colors group"
                              >
                                <div className="space-y-0.5">
                                  <div className="text-xs font-bold text-white group-hover:text-sky-300 flex items-center gap-1.5">
                                    <UserCheck size={13} className="text-sky-400 shrink-0" />
                                    <span>{resp.nome}</span>
                                    <span className="text-[9px] font-medium text-slate-400 bg-white/5 px-1.5 py-0.2 rounded border border-white/5">
                                      {resp.origem}
                                    </span>
                                  </div>
                                  <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                    {resp.cpf && <span>CPF: <strong className="text-slate-300">{resp.cpf}</strong></span>}
                                    {resp.whatsapp && <span>Tel: <strong className="text-slate-300">{resp.whatsapp}</strong></span>}
                                    {resp.cidade && <span>({resp.cidade})</span>}
                                  </div>
                                </div>
                                <span className="text-[10px] font-bold text-sky-400 bg-sky-500/20 group-hover:bg-sky-500 group-hover:text-white px-2.5 py-1 rounded-lg border border-sky-500/30 transition-all shrink-0">
                                  Preencher Dados
                                </span>
                              </button>
                            ))
                          ) : (
                            <div className="p-3 text-center text-xs text-slate-400">
                              Nenhum cliente ou responsável encontrado para "{respSearchQuery}".
                            </div>
                          )}
                        </div>
                      )}

                      {/* Notificação de Responsável Vinculado */}
                      {linkedRespInfo && formData['Responsável Nome'] && (
                        <div className="flex items-center gap-2 text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 rounded-lg">
                          <CheckCircle2 size={13} className="shrink-0" />
                          <span>
                            Dados vinculados com sucesso de: <strong>{formData['Responsável Nome']}</strong>. Todos os dados, endereços e referências foram preenchidos automaticamente.
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                      {/* Nome do Responsável */}
                      <div className="space-y-2 md:col-span-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                          <UserCheck size={11} className="text-sky-400" /> Nome Completo do Responsável
                        </label>
                        <input type="text" name="Responsável Nome" value={formData['Responsável Nome']} onChange={handleChange} placeholder="Nome Completo do Responsável" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all" />
                      </div>
                      {/* Data de Nascimento do Responsável */}
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                          <Calendar size={11} className="text-sky-400"/> Data de Nascimento do Responsável
                        </label>
                        <input 
                          type="date" 
                          name="Responsável Data de Nascimento" 
                          min="1900-01-01"
                          max="2100-12-31"
                          value={formData['Responsável Data de Nascimento']} 
                          onChange={handleChange} 
                          className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all" 
                        />
                      </div>
                      {/* CPF do Responsável */}
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                          <CreditCard size={11} className="text-indigo-400" /> CPF / CNPJ do Responsável
                        </label>
                        <input 
                          type="text" 
                          name="Responsável CPF" 
                          value={formData['Responsável CPF']} 
                          onChange={handleChange} 
                          onBlur={(e) => {
                            const val = e.target.value;
                            setResponsavelCpfError(isValidCpfCnpj(val) ? '' : 'CPF/CNPJ Incorreto');
                          }}
                          placeholder="CPF/CNPJ do Responsável" 
                          className={`w-full bg-black/40 border rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 transition-all ${responsavelCpfError ? 'border-red-500 focus:ring-red-500/50' : 'border-white/10 focus:ring-sky-500/50'}`} 
                        />
                        {responsavelCpfError && <p className="text-red-500 text-xs ml-1 font-bold">{responsavelCpfError}</p>}
                      </div>
                      {/* RG do Responsável */}
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                          <FileText size={11} className="text-indigo-400" /> RG do Responsável
                        </label>
                        <input type="text" name="Responsável RG" value={formData['Responsável RG']} onChange={handleChange} placeholder="RG do Responsável" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all" />
                      </div>

                      {/* Anexo: Foto do Documento do Responsável (RG / CPF / CNH) */}
                      <div className="md:col-span-2 pt-1">
                        <DocumentAttachmentInput
                          label="Foto do Documento do Responsável (RG / CPF / CNH)"
                          helperText="Documento oficial com foto do responsável legal ou tutor"
                          value={formData['Foto Documento Responsável']}
                          onChange={(val) => setFormData(prev => ({ ...prev, 'Foto Documento Responsável': val }))}
                          accentColor="sky"
                          clientName={formData['Responsável Nome'] || ''}
                        />
                      </div>
                      {/* WhatsApp do Responsável */}
                      <div className="space-y-2 md:col-span-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                          <Phone size={11} className="text-emerald-400" /> WhatsApp Principal do Responsável
                        </label>
                        <input type="text" name="Responsável WhatsApp" value={formData['Responsável WhatsApp']} onChange={handleChange} placeholder="WhatsApp do Responsável" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all" />
                      </div>

                      {/* Referência 1 do Responsável */}
                      <div className="space-y-2 p-3.5 rounded-2xl bg-white/[0.03] border border-white/10">
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-300 ml-1 flex items-center gap-1">
                            <PhoneCall size={11} className="text-teal-400" /> Referência 1 (Responsável)
                          </label>
                          <span className="text-[9px] text-slate-500 font-bold uppercase tracking-wider">Contato do Responsável</span>
                        </div>

                        <div>
                          <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                            Nome da Pessoa de Referência 1
                          </label>
                          <input 
                            type="text" 
                            name="Responsável Nome Referência 1" 
                            value={formData['Responsável Nome Referência 1'] || ''} 
                            onChange={handleChange} 
                            placeholder="Nome da pessoa de referência 1" 
                            className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all" 
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                          <div className="sm:col-span-7">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                              Telefone / WhatsApp
                            </label>
                            <input 
                              type="text" 
                              name="Responsável Referência 1" 
                              value={formData['Responsável Referência 1']} 
                              onChange={handleChange} 
                              placeholder="(00) 00000-0000" 
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all" 
                            />
                          </div>
                          <div className="sm:col-span-5">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                              Parentesco
                            </label>
                            <select
                              name="Responsável Parentesco Ref. 1"
                              value={formData['Responsável Parentesco Ref. 1'] || ''}
                              onChange={handleChange}
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all text-xs font-semibold"
                            >
                              <option value="">De quem é?</option>
                              <option value="Mãe">👩 Mãe</option>
                              <option value="Pai">👨 Pai</option>
                              <option value="Esposo(a)">💍 Esposo(a)</option>
                              <option value="Filho(a)">👶 Filho(a)</option>
                              <option value="Irmão/Irmã">👫 Irmão/Irmã</option>
                              <option value="Avô/Avó">👵 Avô/Avó</option>
                              <option value="Tio(a)">🧑‍🤝‍🧑 Tio(a)</option>
                              <option value="Primo(a)">👥 Primo(a)</option>
                              <option value="Namorado(a)">❤️ Namorado(a)</option>
                              <option value="Amigo(a)">🤝 Amigo(a)</option>
                              <option value="Vizinho(a)">🏘️ Vizinho(a)</option>
                              <option value="Trabalho">💼 Trabalho</option>
                              <option value="Outro">📌 Outro</option>
                            </select>
                          </div>
                        </div>
                      </div>

                      {/* Referência 2 do Responsável */}
                      <div className="space-y-2 p-3.5 rounded-2xl bg-white/[0.03] border border-white/10">
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-300 ml-1 flex items-center gap-1">
                            <PhoneCall size={11} className="text-teal-400" /> Referência 2 (Responsável)
                          </label>
                          <span className="text-[9px] text-slate-500 font-bold uppercase tracking-wider">Contato do Responsável</span>
                        </div>

                        <div>
                          <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                            Nome da Pessoa de Referência 2
                          </label>
                          <input 
                            type="text" 
                            name="Responsável Nome Referência 2" 
                            value={formData['Responsável Nome Referência 2'] || ''} 
                            onChange={handleChange} 
                            placeholder="Nome da pessoa de referência 2" 
                            className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all" 
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                          <div className="sm:col-span-7">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                              Telefone / WhatsApp
                            </label>
                            <input 
                              type="text" 
                              name="Responsável Referência 2" 
                              value={formData['Responsável Referência 2']} 
                              onChange={handleChange} 
                              placeholder="(00) 00000-0000" 
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all" 
                            />
                          </div>
                          <div className="sm:col-span-5">
                            <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                              Parentesco
                            </label>
                            <select
                              name="Responsável Parentesco Ref. 2"
                              value={formData['Responsável Parentesco Ref. 2'] || ''}
                              onChange={handleChange}
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-white focus:outline-none focus:ring-2 focus:ring-teal-500/50 transition-all text-xs font-semibold"
                            >
                              <option value="">De quem é?</option>
                              <option value="Mãe">👩 Mãe</option>
                              <option value="Pai">👨 Pai</option>
                              <option value="Esposo(a)">💍 Esposo(a)</option>
                              <option value="Filho(a)">👶 Filho(a)</option>
                              <option value="Irmão/Irmã">👫 Irmão/Irmã</option>
                              <option value="Avô/Avó">👵 Avô/Avó</option>
                              <option value="Tio(a)">🧑‍🤝‍🧑 Tio(a)</option>
                              <option value="Primo(a)">👥 Primo(a)</option>
                              <option value="Namorado(a)">❤️ Namorado(a)</option>
                              <option value="Amigo(a)">🤝 Amigo(a)</option>
                              <option value="Vizinho(a)">🏘️ Vizinho(a)</option>
                              <option value="Trabalho">💼 Trabalho</option>
                              <option value="Outro">📌 Outro</option>
                            </select>
                          </div>
                        </div>
                      </div>
                      
                      {/* Redes do Responsável */}
                      <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                            <Sparkles size={11} className="text-pink-400" /> Instagram
                          </label>
                          <input type="text" name="Responsável Instagram" value={formData['Responsável Instagram']} onChange={handleChange} placeholder="@usuario" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-pink-500/50 transition-all" />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                            <Users size={11} className="text-blue-400" /> Facebook
                          </label>
                          <input type="text" name="Responsável Facebook" value={formData['Responsável Facebook']} onChange={handleChange} placeholder="Nome ou link" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all" />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                            <Activity size={11} className="text-rose-400" /> TikTok
                          </label>
                          <input type="text" name="Responsável TikTok" value={formData['Responsável TikTok']} onChange={handleChange} placeholder="@usuario" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-rose-400/50 transition-all" />
                        </div>
                      </div>

                      {/* Endereço do Responsável */}
                      <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-4 gap-4 pt-2">
                        <div className="space-y-2 md:col-span-1">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                            <Compass size={11} className="text-sky-400" /> CEP
                          </label>
                          <input type="text" name="Responsável CEP" value={formData['Responsável CEP']} onChange={handleChange} placeholder="00000-000" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all" />
                        </div>
                        <div className="space-y-2 md:col-span-3">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                            <MapPin size={11} className="text-sky-400" /> Rua / Logradouro
                          </label>
                          <input type="text" name="Responsável Rua" value={formData['Responsável Rua']} onChange={handleChange} placeholder="Rua do Responsável" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all" />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                            <Hash size={11} className="text-sky-400" /> Número
                          </label>
                          <input type="text" name="Responsável Número" value={formData['Responsável Número']} onChange={handleChange} placeholder="Nº" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all" />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                            <Home size={11} className="text-sky-400" /> Bairro
                          </label>
                          <input type="text" name="Responsável Bairro" value={formData['Responsável Bairro']} onChange={handleChange} placeholder="Bairro" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all" />
                        </div>
                        <div className="space-y-2 md:col-span-1">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                            <Building2 size={11} className="text-sky-400" /> Cidade
                          </label>
                          <input type="text" name="Responsável Cidade" value={formData['Responsável Cidade']} onChange={handleChange} placeholder="Cidade" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all" />
                        </div>
                        <div className="space-y-2 md:col-span-1">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 flex items-center gap-1">
                            <MapIcon size={11} className="text-sky-400" /> Estado
                          </label>
                          <input type="text" name="Responsável Estado" value={formData['Responsável Estado']} onChange={handleChange} placeholder="Estado" className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-sky-500/50 transition-all uppercase" maxLength={2} />
                        </div>

                        {/* Anexo: Foto do Comprovante de Residência do Responsável */}
                        <div className="md:col-span-4 pt-1">
                          <DocumentAttachmentInput
                            label="Foto do Comprovante de Residência do Responsável"
                            helperText="Comprovante de endereço do responsável (caso resida em endereço diferente)"
                            value={formData['Foto Comprovante Residência Responsável']}
                            onChange={(val) => setFormData(prev => ({ ...prev, 'Foto Comprovante Residência Responsável': val }))}
                            accentColor="teal"
                            clientName={formData['Responsável Nome'] || ''}
                          />
                        </div>
                      </div>
                    </div>
                  </div>



                </div>

                <div className="pt-6 mt-6 border-t border-white/5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4">
                  {editingClientData && ['admin', 'administrativo'].includes(currentUser?.role) && onDeleteClient && (
                    <button 
                      type="button"
                      onClick={() => {
                        const nome = editingClientData['Nome Completo'] || editingClientData['NOME'] || 'este cliente';
                        if (window.confirm(`Tem certeza que deseja excluir o cadastro de "${nome}"? Esta ação removerá o cliente da base de dados e não pode ser desfeita.`)) {
                          onDeleteClient(editingClientData);
                          setIsAdding(false);
                          setEditingClientData(null);
                        }
                      }}
                      className="w-full sm:w-auto px-5 py-3 rounded-xl font-bold bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white border border-rose-500/20 transition-all flex items-center justify-center gap-2"
                    >
                      <Trash2 size={16} /> Excluir Cliente
                    </button>
                  )}

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-4 sm:ml-auto w-full sm:w-auto">
                    {clientsData.length > 0 && (
                      <button 
                        type="button"
                        onClick={() => {
                          resetClientForm(userCity || '');
                          setIsAdding(false);
                        }}
                        className="w-full sm:w-auto px-6 py-3 rounded-xl font-bold text-slate-400 hover:text-white hover:bg-white/5 transition-all text-center"
                      >
                        Cancelar
                      </button>
                    )}
                    <button 
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full sm:w-auto px-6 py-3 bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white rounded-xl font-black transition-all flex items-center justify-center gap-2 shadow-lg shadow-sky-500/25 disabled:opacity-50"
                    >
                      {isSubmitting ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                          Salvando...
                        </>
                      ) : (
                        <>
                          <CheckCircle size={18} /> {editingClientData ? 'Salvar Alterações' : 'Cadastrar Cliente'}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal e Área de Impressão da OS */}
      <OSGeneratorModal 
        isOpen={!!osClientData} 
        clientData={osClientData || {}} 
        saleData={osSaleData}
        forceNewOS={forceNewOSInModal}
        selectedCity={normalizeStoreCity(osSaleData?.['selectedCity'] || osSaleData?.['UNIDADE'] || osSaleData?.['LOJA'] || userCity || osSaleData?.['CIDADE'] || osClientData?.['Cidade'] || osClientData?.['CIDADE'], '')}
        initialCity={normalizeStoreCity(osSaleData?.['selectedCity'] || osSaleData?.['UNIDADE'] || osSaleData?.['LOJA'] || userCity || osSaleData?.['CIDADE'] || osClientData?.['Cidade'] || osClientData?.['CIDADE'], '')}
        lentesData={filteredLentes}
        armacoesData={filteredArmacoes}
        salesData={salesData}
        currentUser={currentUser}
        receberData={receberData}
        clientsData={clientsData}
        vouchersData={data?.['VOUCHERS'] || data?.VOUCHERS || []}
        onClose={() => {
          setOsClientData(null);
          setOsSaleData(null);
        }} 
        onSaveAndPrint={handleSaveAndPrintOS} 
      />
      
      {osDataForPrint && (
        <PrintableOS clientData={osClientData || osDataForPrint?.clientData || {}} osData={osDataForPrint} />
      )}

      {/* Modal de Perfil e Histórico */}
      <ClientProfileModal
        isOpen={!!profileClientData}
        onClose={() => setProfileClientData(null)}
        clientData={profileClientData}
        clientsData={clientsData}
        currentUser={currentUser}
        onDeleteClient={onDeleteClient}
        onUpdateClient={async (params) => {
          let res = { ok: true, synced: true, queued: false };
          if (onUpdateClient) {
            const out = await onUpdateClient(params);
            if (out && typeof out === 'object') res = out;
          }
          if (res?.ok !== false && params?.newRow) {
            setProfileClientData(params.newRow);
          }
          return res;
        }}
        clientHistory={salesData.filter(sale => isSameClient(profileClientData, sale))}
        receberData={receberData}
        data={data}
        onUpdateRow={onUpdateRow}
        onDeleteRow={onDeleteRow}
        onAddRow={onAddRow}
        onUpdateSale={(oldSale, updatedSale) => {
          if (onUpdateSale) {
            return onUpdateSale(oldSale, updatedSale);
          } else if (onUpdateRow) {
            return onUpdateRow('Registro_Vendas', oldSale, updatedSale);
          }
          return null;
        }}
        onUpdateStatus={(newStatus) => {
          if (onUpdateClient && profileClientData) {
            const pendingToSettle = (newStatus === 'Em dia' && receberData && receberData.length > 0)
              ? receberData.filter(conta => {
                  const st = (conta.STATUS || conta.status || '').trim().toLowerCase();
                  return isSameClient(profileClientData, conta) && ['pendente', 'atrasado', 'inadimplente'].includes(st);
                })
              : [];

            if (pendingToSettle.length > 0) {
              const confirmMass = window.confirm(
                `Este cliente possui ${pendingToSettle.length} parcela(s) em aberto no financeiro.\n\nDeseja realmente marcar o cliente como "Em dia" e quitar TODAS essas parcelas automaticamente?`
              );
              if (!confirmMass) return;
            }

            const nowL = new Date();
            const todayIsoLocal = `${nowL.getFullYear()}-${String(nowL.getMonth() + 1).padStart(2, '0')}-${String(nowL.getDate()).padStart(2, '0')}`;
            const updatedCliStatus = {
              ...profileClientData,
              'Status de Pagamento': newStatus,
              ...(newStatus === 'Em dia' ? { 'Valor Devido': '0,00', 'Data de Vencimento': '' } : {})
            };
            onUpdateClient({
              oldRow: profileClientData,
              newRow: updatedCliStatus
            });
            setProfileClientData(updatedCliStatus);

            // Sincronização com Contas a Receber do ERP com casamento estrito
            if (newStatus === 'Em dia' && pendingToSettle.length > 0 && onUpdateRow) {
              pendingToSettle.forEach(conta => {
                onUpdateRow('CONTAS_RECEBER', conta, {
                  ...conta,
                  STATUS: 'Recebido',
                  status: 'Recebido',
                  DATA_RECEBIMENTO: todayIsoLocal,
                  DATA_PAGAMENTO: todayIsoLocal
                });
              });
            }
          }
        }}
        onAddPurchase={(newPurchase) => {
          if (onAddSale) {
            const clientId = profileClientData?.id || profileClientData?.['_id'] || '';
            const clientCpf = String(profileClientData?.['CPF / CNPJ'] || profileClientData?.['CPF'] || '').trim();
            onAddSale({
              ...newPurchase,
              'CLIENTE_ID': clientId,
              'CLIENTE_CPF': clientCpf,
              'CPF': clientCpf,
              'NOME CLIENTE': profileClientData?.['Nome Completo'] || profileClientData?.['NOME'] || '',
              'CLIENTE': profileClientData?.['Nome Completo'] || profileClientData?.['NOME'] || ''
            });
          }
        }}
        onEditClick={(latestClient) => {
          handleStartEditClient(latestClient || profileClientData);
        }}
        onGenerateOS={(clientData) => {
          handleOpenOSModal(clientData);
          setProfileClientData(null);
        }}
        onDeleteSale={async (historyIndex, deleteDebt = true) => {
          const clientSales = salesData.filter(sale => isSameClient(profileClientData, sale));
          const saleToDelete = clientSales[historyIndex];
          if (saleToDelete) {
            const osNum = String(saleToDelete['OS DA VENDA'] || saleToDelete['OS'] || saleToDelete['VENDA_OS'] || '').trim();
            const fullData = data && Object.keys(data).length > 0 ? data : {
              Registro_Vendas: salesData,
              CONTAS_RECEBER: receberData,
              CAD_ARMACOES: armacoesData,
              CAD_LENTES: lentesData,
              CLIENTES_CADASTRADOS: clientsData
            };

            try {
              await executeOSCascadeDeletion({
                osNumber: osNum,
                saleRow: saleToDelete,
                data: fullData,
                clientsData,
                onDeleteRow,
                onUpdateRow,
                deleteDebt
              });
            } catch (err) {
              console.warn('Aviso ao excluir venda em cascata:', err);
              if (onDeleteSale) {
                onDeleteSale(saleToDelete);
              }
            }
          }
        }}
        onRegisterPayment={handleConfirmPayment}
        data={data}
        receberData={receberData}
        onUpdateRow={onUpdateRow}
        onAddRow={onAddRow}
      />
    </motion.div>
  );
};

export default ClientRegistration;
