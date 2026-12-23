/**
 * clientEditUtils.js
 * Utilitários compartilhados de saneamento, sincronização de aliases, validação de duplicidade
 * e controle de tamanho de documento para edição de clientes (CLIENTES_CADASTRADOS).
 */

export const FIRESTORE_SAFE_DOC_BYTES = 950 * 1024; // 950 KB (margem segura abaixo do teto de 1 MB do Firestore)

export const EPHEMERAL_CLIENT_KEYS = [
  '_totalRecebidoERP',
  '_totalPendenteERP',
  '_totalVencidoERP',
  '_qtdBoletos',
  '_docId'
];

/**
 * Grupos canônicos de aliases de campos de cliente.
 * Sempre que o campo canônico estiver presente em `formValues`, todos os aliases do grupo
 * recebem exatamente o novo valor (inclusive string vazia "" quando o usuário limpa o campo).
 */
export const CLIENT_FIELD_ALIAS_GROUPS = [
  {
    canonical: 'Nome Completo',
    syncAll: ['Nome Completo', 'NOME', 'Nome', 'CLIENTE'],
    legacyAliases: ['NOME DO CLIENTE']
  },
  {
    canonical: 'CPF / CNPJ',
    syncAll: ['CPF / CNPJ', 'CPF'],
    legacyAliases: ['CNPJ', 'CPF/CNPJ']
  },
  {
    canonical: 'RG',
    syncAll: ['RG'],
    legacyAliases: ['RG / IE', 'rg']
  },
  {
    canonical: 'Data de Nascimento',
    syncAll: ['Data de Nascimento'],
    legacyAliases: ['DATA NASCIMENTO', 'DATA_NASCIMENTO', 'Dt. Nasc.']
  },
  {
    canonical: 'WhatsApp',
    syncAll: ['WhatsApp', 'TELEFONE', 'TELEFONE CLIENTE', 'Celular'],
    legacyAliases: ['TEL']
  },
  {
    canonical: 'E-mail',
    syncAll: ['E-mail'],
    legacyAliases: ['EMAIL', 'Email']
  },
  {
    canonical: 'Instagram',
    syncAll: ['Instagram'],
    legacyAliases: ['INSTAGRAM']
  },
  {
    canonical: 'Facebook',
    syncAll: ['Facebook'],
    legacyAliases: ['FACEBOOK']
  },
  {
    canonical: 'TikTok',
    syncAll: ['TikTok'],
    legacyAliases: ['TIKTOK']
  },
  {
    canonical: 'CEP',
    syncAll: ['CEP'],
    legacyAliases: ['cep']
  },
  {
    canonical: 'Rua',
    syncAll: ['Rua', 'RUA', 'ENDEREÇO'],
    legacyAliases: ['Endereço', 'Endereco', 'Logradouro']
  },
  {
    canonical: 'Número',
    syncAll: ['Número'],
    legacyAliases: ['NUMERO', 'Nº', 'Numero']
  },
  {
    canonical: 'Bairro',
    syncAll: ['Bairro'],
    legacyAliases: ['BAIRRO']
  },
  {
    canonical: 'Cidade',
    syncAll: ['Cidade', 'CIDADE'],
    legacyAliases: ['UNIDADE', 'Loja', 'LOJA']
  },
  {
    canonical: 'Estado',
    syncAll: ['Estado', 'ESTADO', 'UF'],
    legacyAliases: []
  },
  {
    canonical: 'Nome Referência 1',
    syncAll: ['Nome Referência 1'],
    legacyAliases: ['Nome Ref. 1', 'NOME_REF_1', 'NOME REFERENCIA 1']
  },
  {
    canonical: 'Referência 1',
    syncAll: ['Referência 1'],
    legacyAliases: ['REFERENCIA 1', 'Ref. 1']
  },
  {
    canonical: 'Parentesco Ref. 1',
    syncAll: ['Parentesco Ref. 1'],
    legacyAliases: ['PARENTESCO REF. 1', 'Parentesco 1']
  },
  {
    canonical: 'Nome Referência 2',
    syncAll: ['Nome Referência 2'],
    legacyAliases: ['Nome Ref. 2', 'NOME_REF_2', 'NOME REFERENCIA 2']
  },
  {
    canonical: 'Referência 2',
    syncAll: ['Referência 2'],
    legacyAliases: ['REFERENCIA 2', 'Ref. 2']
  },
  {
    canonical: 'Parentesco Ref. 2',
    syncAll: ['Parentesco Ref. 2'],
    legacyAliases: ['PARENTESCO REF. 2', 'Parentesco 2']
  },
  {
    canonical: 'Responsável Nome',
    syncAll: ['Responsável Nome'],
    legacyAliases: ['Responsável', 'Responsável Legal', 'RESPONSAVEL', 'RESPONSAVEL_NOME', 'RESPONSAVEL_LEGAL', 'NOME RESPONSAVEL', 'responsavelNome', 'Nome Responsável']
  },
  {
    canonical: 'Responsável Data de Nascimento',
    syncAll: ['Responsável Data de Nascimento'],
    legacyAliases: ['RESPONSAVEL_DATA_NASCIMENTO']
  },
  {
    canonical: 'Responsável CPF',
    syncAll: ['Responsável CPF'],
    legacyAliases: ['RESPONSAVEL_CPF', 'responsavelCpf', 'CPF Responsável']
  },
  {
    canonical: 'Responsável RG',
    syncAll: ['Responsável RG'],
    legacyAliases: ['RESPONSAVEL_RG']
  },
  {
    canonical: 'Responsável WhatsApp',
    syncAll: ['Responsável WhatsApp'],
    legacyAliases: ['RESPONSAVEL_WHATSAPP', 'RESPONSAVEL_TELEFONE']
  },
  {
    canonical: 'Responsável Nome Referência 1',
    syncAll: ['Responsável Nome Referência 1'],
    legacyAliases: ['Responsável Nome Ref. 1', 'RESPONSAVEL_NOME_REF_1']
  },
  {
    canonical: 'Responsável Referência 1',
    syncAll: ['Responsável Referência 1'],
    legacyAliases: ['RESPONSAVEL_REF_1']
  },
  {
    canonical: 'Responsável Parentesco Ref. 1',
    syncAll: ['Responsável Parentesco Ref. 1'],
    legacyAliases: ['RESPONSAVEL_PARENTESCO_1']
  },
  {
    canonical: 'Responsável Nome Referência 2',
    syncAll: ['Responsável Nome Referência 2'],
    legacyAliases: ['Responsável Nome Ref. 2', 'RESPONSAVEL_NOME_REF_2']
  },
  {
    canonical: 'Responsável Referência 2',
    syncAll: ['Responsável Referência 2'],
    legacyAliases: ['RESPONSAVEL_REF_2']
  },
  {
    canonical: 'Responsável Parentesco Ref. 2',
    syncAll: ['Responsável Parentesco Ref. 2'],
    legacyAliases: ['RESPONSAVEL_PARENTESCO_2']
  },
  {
    canonical: 'Responsável Instagram',
    syncAll: ['Responsável Instagram'],
    legacyAliases: ['RESPONSAVEL_INSTAGRAM']
  },
  {
    canonical: 'Responsável Facebook',
    syncAll: ['Responsável Facebook'],
    legacyAliases: ['RESPONSAVEL_FACEBOOK']
  },
  {
    canonical: 'Responsável TikTok',
    syncAll: ['Responsável TikTok'],
    legacyAliases: ['RESPONSAVEL_TIKTOK']
  },
  {
    canonical: 'Responsável CEP',
    syncAll: ['Responsável CEP'],
    legacyAliases: ['RESPONSAVEL_CEP']
  },
  {
    canonical: 'Responsável Rua',
    syncAll: ['Responsável Rua'],
    legacyAliases: ['RESPONSAVEL_RUA', 'RESPONSAVEL_ENDERECO']
  },
  {
    canonical: 'Responsável Número',
    syncAll: ['Responsável Número'],
    legacyAliases: ['RESPONSAVEL_NUMERO']
  },
  {
    canonical: 'Responsável Bairro',
    syncAll: ['Responsável Bairro'],
    legacyAliases: ['RESPONSAVEL_BAIRRO']
  },
  {
    canonical: 'Responsável Cidade',
    syncAll: ['Responsável Cidade'],
    legacyAliases: ['RESPONSAVEL_CIDADE']
  },
  {
    canonical: 'Responsável Estado',
    syncAll: ['Responsável Estado'],
    legacyAliases: ['RESPONSAVEL_ESTADO']
  },
  {
    canonical: 'Foto Documento Cliente',
    syncAll: ['Foto Documento Cliente'],
    legacyAliases: ['fotoDocumentoCliente', 'FOTO_DOCUMENTO_CLIENTE'],
    singleBlobKey: true
  },
  {
    canonical: 'Foto Comprovante Residência Cliente',
    syncAll: ['Foto Comprovante Residência Cliente'],
    legacyAliases: ['fotoComprovanteResidenciaCliente', 'FOTO_COMPROVANTE_CLIENTE'],
    singleBlobKey: true
  },
  {
    canonical: 'Foto Documento Responsável',
    syncAll: ['Foto Documento Responsável'],
    legacyAliases: ['fotoDocumentoResponsavel', 'FOTO_DOCUMENTO_RESPONSAVEL'],
    singleBlobKey: true
  },
  {
    canonical: 'Foto Comprovante Residência Responsável',
    syncAll: ['Foto Comprovante Residência Responsável'],
    legacyAliases: ['fotoComprovanteResidenciaResponsavel', 'FOTO_COMPROVANTE_RESPONSAVEL'],
    singleBlobKey: true
  },
  {
    canonical: 'Foto da Receita',
    syncAll: ['Foto da Receita'],
    legacyAliases: ['RECEITA_FOTO', 'FOTO_RECEITA', 'fotoReceita', 'receitaFoto'],
    singleBlobKey: true
  },
  {
    canonical: 'Marca de Lente',
    syncAll: ['Marca de Lente'],
    legacyAliases: ['LENTE', 'MARCA DE LENTE', 'Lente']
  },
  {
    canonical: 'Modelo de Armação',
    syncAll: ['Modelo de Armação'],
    legacyAliases: ['ARMAÇÃO', 'MODELO DE ARMAÇÃO', 'ARMACAO', 'Armação']
  },
  {
    canonical: 'Status de Pagamento',
    syncAll: ['Status de Pagamento'],
    legacyAliases: ['STATUS', 'status']
  },
  {
    canonical: 'Valor Devido',
    syncAll: ['Valor Devido'],
    legacyAliases: ['VALOR DEVIDO', 'VALOR_DEVIDO', 'SALDO_DEVEDOR']
  },
  {
    canonical: 'Data de Vencimento',
    syncAll: ['Data de Vencimento'],
    legacyAliases: ['DATA VENCIMENTO', 'DATA_VENCIMENTO']
  }
];

/**
 * Remove propriedades computadas/temporárias de UI antes de salvar o cliente no Firestore.
 */
export const stripEphemeralClientFields = (clientObj = {}) => {
  if (!clientObj || typeof clientObj !== 'object') return {};
  const clean = { ...clientObj };
  EPHEMERAL_CLIENT_KEYS.forEach((k) => {
    delete clean[k];
  });
  return clean;
};

/**
 * Estima o tamanho real em bytes UTF-8 do documento JSON para prevenir rejeições > 1 MB no Firestore.
 */
export const estimateFirestoreDocBytes = (obj) => {
  try {
    const json = JSON.stringify(obj || {});
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(json).length;
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.byteLength(json, 'utf8');
    }
    return json.length * 2;
  } catch {
    return 0;
  }
};

/**
 * Extrai os valores canônicos do formulário de edição de cliente a partir de um registro do cliente.
 */
export const extractClientEditFormValues = (client = {}, lastSale = null) => ({
  id: client.id || client['_id'] || undefined,
  'Nome Completo': client['Nome Completo'] || client['NOME'] || client['Nome'] || client['NOME DO CLIENTE'] || client['CLIENTE'] || '',
  'Data de Nascimento': client['Data de Nascimento'] || client['DATA NASCIMENTO'] || client['DATA_NASCIMENTO'] || client['Dt. Nasc.'] || '',
  'CPF / CNPJ': client['CPF / CNPJ'] || client['CPF'] || client['CNPJ'] || client['CPF/CNPJ'] || '',
  'RG': client['RG'] || client['RG / IE'] || client['rg'] || '',
  'WhatsApp': client['WhatsApp'] || client['TELEFONE'] || client['TELEFONE CLIENTE'] || client['Celular'] || client['TEL'] || '',
  'Nome Referência 1': client['Nome Referência 1'] || client['Nome Ref. 1'] || client['NOME_REF_1'] || client['NOME REFERENCIA 1'] || '',
  'Referência 1': client['Referência 1'] || client['REFERENCIA 1'] || client['Ref. 1'] || '',
  'Parentesco Ref. 1': client['Parentesco Ref. 1'] || client['PARENTESCO REF. 1'] || client['Parentesco 1'] || '',
  'Nome Referência 2': client['Nome Referência 2'] || client['Nome Ref. 2'] || client['NOME_REF_2'] || client['NOME REFERENCIA 2'] || '',
  'Referência 2': client['Referência 2'] || client['REFERENCIA 2'] || client['Ref. 2'] || '',
  'Parentesco Ref. 2': client['Parentesco Ref. 2'] || client['PARENTESCO REF. 2'] || client['Parentesco 2'] || '',
  'E-mail': client['E-mail'] || client['EMAIL'] || client['Email'] || '',
  'Instagram': client['Instagram'] || client['INSTAGRAM'] || '',
  'Facebook': client['Facebook'] || client['FACEBOOK'] || '',
  'TikTok': client['TikTok'] || client['TIKTOK'] || '',
  'CEP': client['CEP'] || '',
  'Rua': client['Rua'] || client['RUA'] || client['ENDEREÇO'] || client['Endereco'] || client['Logradouro'] || '',
  'Número': client['Número'] || client['NUMERO'] || client['Nº'] || client['Numero'] || '',
  'Bairro': client['Bairro'] || client['BAIRRO'] || '',
  'Cidade': client['Cidade'] || client['CIDADE'] || client['UNIDADE'] || client['Loja'] || '',
  'Estado': client['Estado'] || client['ESTADO'] || client['UF'] || '',
  'Responsável Nome': client['Responsável Nome'] || client['Responsável'] || client['Responsável Legal'] || client['RESPONSAVEL'] || client['RESPONSAVEL_NOME'] || client['NOME RESPONSAVEL'] || '',
  'Responsável Data de Nascimento': client['Responsável Data de Nascimento'] || client['RESPONSAVEL_DATA_NASCIMENTO'] || '',
  'Responsável CPF': client['Responsável CPF'] || client['RESPONSAVEL_CPF'] || '',
  'Responsável RG': client['Responsável RG'] || client['RESPONSAVEL_RG'] || '',
  'Responsável WhatsApp': client['Responsável WhatsApp'] || client['RESPONSAVEL_WHATSAPP'] || client['RESPONSAVEL_TELEFONE'] || '',
  'Responsável Nome Referência 1': client['Responsável Nome Referência 1'] || client['Responsável Nome Ref. 1'] || client['RESPONSAVEL_NOME_REF_1'] || '',
  'Responsável Referência 1': client['Responsável Referência 1'] || client['RESPONSAVEL_REF_1'] || '',
  'Responsável Parentesco Ref. 1': client['Responsável Parentesco Ref. 1'] || client['RESPONSAVEL_PARENTESCO_1'] || '',
  'Responsável Nome Referência 2': client['Responsável Nome Referência 2'] || client['Responsável Nome Ref. 2'] || client['RESPONSAVEL_NOME_REF_2'] || '',
  'Responsável Referência 2': client['Responsável Referência 2'] || client['RESPONSAVEL_REF_2'] || '',
  'Responsável Parentesco Ref. 2': client['Responsável Parentesco Ref. 2'] || client['RESPONSAVEL_PARENTESCO_2'] || '',
  'Responsável Instagram': client['Responsável Instagram'] || client['RESPONSAVEL_INSTAGRAM'] || '',
  'Responsável Facebook': client['Responsável Facebook'] || client['RESPONSAVEL_FACEBOOK'] || '',
  'Responsável TikTok': client['Responsável TikTok'] || client['RESPONSAVEL_TIKTOK'] || '',
  'Responsável CEP': client['Responsável CEP'] || client['RESPONSAVEL_CEP'] || '',
  'Responsável Rua': client['Responsável Rua'] || client['RESPONSAVEL_RUA'] || client['RESPONSAVEL_ENDERECO'] || '',
  'Responsável Número': client['Responsável Número'] || client['RESPONSAVEL_NUMERO'] || '',
  'Responsável Bairro': client['Responsável Bairro'] || client['RESPONSAVEL_BAIRRO'] || '',
  'Responsável Cidade': client['Responsável Cidade'] || client['RESPONSAVEL_CIDADE'] || '',
  'Responsável Estado': client['Responsável Estado'] || client['RESPONSAVEL_ESTADO'] || '',
  'Foto Documento Cliente': client['Foto Documento Cliente'] || client['fotoDocumentoCliente'] || client['FOTO_DOCUMENTO_CLIENTE'] || '',
  'Foto Comprovante Residência Cliente': client['Foto Comprovante Residência Cliente'] || client['fotoComprovanteResidenciaCliente'] || client['FOTO_COMPROVANTE_CLIENTE'] || '',
  'Foto Documento Responsável': client['Foto Documento Responsável'] || client['fotoDocumentoResponsavel'] || client['FOTO_DOCUMENTO_RESPONSAVEL'] || '',
  'Foto Comprovante Residência Responsável': client['Foto Comprovante Residência Responsável'] || client['fotoComprovanteResidenciaResponsavel'] || client['FOTO_COMPROVANTE_RESPONSAVEL'] || '',
  'Foto da Receita': client['Foto da Receita'] || client['RECEITA_FOTO'] || client['FOTO_RECEITA'] || client['fotoReceita'] || client['receitaFoto'] || '',
  'Marca de Lente': client['Marca de Lente'] || client['LENTE'] || client['MARCA DE LENTE'] || client['Lente'] || lastSale?.['LENTE'] || lastSale?.['PRODUTO'] || '',
  'Modelo de Armação': client['Modelo de Armação'] || client['ARMAÇÃO'] || client['MODELO DE ARMAÇÃO'] || client['ARMACAO'] || client['Armação'] || lastSale?.['ARMAÇÃO'] || '',
  'Status de Pagamento': client['Status de Pagamento'] || client['STATUS'] || client['status'] || 'Em dia',
  'Valor Devido': client['Valor Devido'] || client['VALOR DEVIDO'] || client['VALOR_DEVIDO'] || client['SALDO_DEVEDOR'] || '',
  'Data de Vencimento': client['Data de Vencimento'] || client['DATA VENCIMENTO'] || client['DATA_VENCIMENTO'] || ''
});

export const normalizePersonName = (val) =>
  String(val || '').replace(/\s+/g, ' ').trim();

export const normalizePersonNameKey = (val) =>
  normalizePersonName(val)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export const normalizeClientCityName = (val) => {
  const clean = String(val || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const low = clean.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (low === 'cajati') return 'Cajati';
  if (low === 'registro') return 'Registro';
  if (low === 'jacupiranga') return 'Jacupiranga';
  if (low === 'venda externa' || low === 'externa') return 'Venda Externa';
  return clean;
};

export const formatCpfCnpjInput = (raw) => {
  let value = String(raw || '').replace(/\D/g, '');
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
  return value.slice(0, 18);
};

export const formatCepInput = (raw) => {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 8);
  if (digits.length > 5) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return digits;
};

export const isValidCpfCnpj = (val) => {
  if (!val) return true;
  const clean = String(val).replace(/\D/g, '');
  if (clean.length === 0) return true;
  if (clean.length === 11) {
    if (/^(\d)\1+$/.test(clean)) return false;
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += parseInt(clean.charAt(i), 10) * (10 - i);
    let rev = 11 - (sum % 11);
    if (rev === 10 || rev === 11) rev = 0;
    if (rev !== parseInt(clean.charAt(9), 10)) return false;
    sum = 0;
    for (let i = 0; i < 10; i++) sum += parseInt(clean.charAt(i), 10) * (11 - i);
    rev = 11 - (sum % 11);
    if (rev === 10 || rev === 11) rev = 0;
    if (rev !== parseInt(clean.charAt(10), 10)) return false;
    return true;
  }
  if (clean.length === 14) {
    if (/^(\d)\1+$/.test(clean)) return false;
    let length = clean.length - 2;
    let numbers = clean.substring(0, length);
    const digits = clean.substring(length);
    let sum = 0;
    let pos = length - 7;
    for (let i = length; i >= 1; i--) {
      sum += parseInt(numbers.charAt(length - i), 10) * pos--;
      if (pos < 2) pos = 9;
    }
    let result = sum % 11 < 2 ? 0 : 11 - (sum % 11);
    if (result !== parseInt(digits.charAt(0), 10)) return false;
    length += 1;
    numbers = clean.substring(0, length);
    sum = 0;
    pos = length - 7;
    for (let i = length; i >= 1; i--) {
      sum += parseInt(numbers.charAt(length - i), 10) * pos--;
      if (pos < 2) pos = 9;
    }
    result = sum % 11 < 2 ? 0 : 11 - (sum % 11);
    if (result !== parseInt(digits.charAt(1), 10)) return false;
    return true;
  }
  return false;
};

/**
 * Monta o payload limpo e consistente de atualização de cliente:
 * - Remove campos temporários (_total*ERP, _qtdBoletos).
 * - Respeita limpeza voluntária de campos (ex: apagar CPF, telefone, foto ou responsável realmente limpa!).
 * - Sincroniza ou limpa todos os aliases legados para que valores antigos nunca ressuscitem.
 * - Atualiza updatedAt e _updatedAtMs preservando id e createdAt.
 */
export const buildSanitizedClientUpdate = (baseClient = {}, formValues = {}, nowMs = Date.now()) => {
  const cleanBase = stripEphemeralClientFields(baseClient);
  const cleanForm = stripEphemeralClientFields(formValues);

  if (typeof cleanForm['Nome Completo'] === 'string') {
    cleanForm['Nome Completo'] = normalizePersonName(cleanForm['Nome Completo']);
  }
  if (typeof cleanForm['Responsável Nome'] === 'string') {
    cleanForm['Responsável Nome'] = normalizePersonName(cleanForm['Responsável Nome']);
  }
  if (typeof cleanForm['Cidade'] === 'string' && cleanForm['Cidade'].trim()) {
    cleanForm['Cidade'] = normalizeClientCityName(cleanForm['Cidade']);
  }

  const merged = {
    ...cleanBase,
    ...cleanForm
  };

  CLIENT_FIELD_ALIAS_GROUPS.forEach(({ canonical, syncAll, legacyAliases, singleBlobKey }) => {
    if (Object.prototype.hasOwnProperty.call(cleanForm, canonical)) {
      const rawVal = cleanForm[canonical];
      const nextVal = rawVal === undefined || rawVal === null ? '' : rawVal;

      syncAll.forEach((key) => {
        merged[key] = nextVal;
      });
      legacyAliases.forEach((legacyKey) => {
        if (Object.prototype.hasOwnProperty.call(merged, legacyKey)) {
          // Para anexos Base64 (singleBlobKey), nunca duplica o blob em chaves legadas — limpa para economizar o limite de 1 MB do Firestore
          merged[legacyKey] = singleBlobKey ? '' : nextVal;
        }
      });
    }
  });

  // Garante que o Nome nunca fique vazio caso o formulário não tenha enviado o campo
  const resolvedNome = normalizePersonName(merged['Nome Completo'] || '')
    || normalizePersonName(cleanBase['Nome Completo'] || cleanBase['NOME'] || cleanBase['Nome'] || '');
  if (resolvedNome) {
    merged['Nome Completo'] = resolvedNome;
    merged['NOME'] = resolvedNome;
    merged['Nome'] = resolvedNome;
    merged['CLIENTE'] = resolvedNome;
  }

  merged.id = cleanBase.id || cleanBase._id || cleanForm.id || `client_${nowMs}`;
  if (!merged.createdAt) {
    merged.createdAt = cleanBase.createdAt || cleanBase.updatedAt || new Date(nowMs).toISOString();
  }
  merged.updatedAt = new Date(nowMs).toISOString();
  merged._updatedAtMs = nowMs;

  return stripEphemeralClientFields(merged);
};

/**
 * Validação unificada de duplicidade de Nome e CPF de cliente.
 * Normaliza espaços múltiplos e acentos na comparação e retorna também `matchedClient`.
 * Permite repetir Nome/CPF apenas quando houver Responsável preenchido (vínculo de dependente).
 */
export const checkClientDuplicate = (form, editingClient, clients) => {
  if (!form || !Array.isArray(clients) || clients.length === 0) {
    return { isDuplicate: false, errorName: '', errorCpf: '', matchedClient: null };
  }

  const formName = normalizePersonNameKey(form['Nome Completo'] || form['NOME'] || '');
  const formCpf = String(form['CPF / CNPJ'] || form['CPF'] || '').replace(/\D/g, '');
  const formHasResp = Boolean(
    String(form['Responsável Nome'] || form['Responsável'] || '').trim() ||
    String(form['Responsável CPF'] || '').replace(/\D/g, '')
  );

  let errorName = '';
  let errorCpf = '';
  let matchedClient = null;

  const editId = editingClient?.id || editingClient?.['_id'];
  const editOriginalName = normalizePersonNameKey(editingClient?.['Nome Completo'] || editingClient?.['NOME'] || editingClient?.['Nome'] || '');
  const editOriginalCpf = String(editingClient?.['CPF / CNPJ'] || editingClient?.['CPF'] || '').replace(/\D/g, '');

  for (const c of clients) {
    if (!c) continue;
    if (editingClient) {
      if (c === editingClient) continue;
      if (editId && (c.id === editId || c['_id'] === editId)) continue;

      const cItemName = normalizePersonNameKey(c['Nome Completo'] || c['NOME'] || '');
      const cItemCpf = String(c['CPF / CNPJ'] || c['CPF'] || '').replace(/\D/g, '');
      if (editOriginalName && cItemName === editOriginalName) {
        if (!editOriginalCpf || cItemCpf === editOriginalCpf) {
          continue;
        }
      }
    }

    const cName = normalizePersonNameKey(c['Nome Completo'] || c['NOME'] || '');
    const cCpf = String(c['CPF / CNPJ'] || c['CPF'] || '').replace(/\D/g, '');
    const cHasResp = Boolean(
      String(c['Responsável Nome'] || c['Responsável'] || '').trim() ||
      String(c['Responsável CPF'] || '').replace(/\D/g, '')
    );

    if (formCpf && formCpf.length >= 11 && cCpf && cCpf === formCpf) {
      const isRespLink = formHasResp || cHasResp;
      if (!isRespLink) {
        errorCpf = `O CPF informado já pertence ao cliente "${c['Nome Completo'] || c['NOME'] || 'sem nome'}". Só é permitido repetir CPF se for Responsável de dependente.`;
        if (!matchedClient) matchedClient = c;
      }
    }

    if (formName && formName.length >= 3 && cName && cName === formName) {
      const isRespLink = formHasResp || cHasResp;
      if (!isRespLink) {
        errorName = `Já existe um cliente cadastrado com o nome "${c['Nome Completo'] || c['NOME']}". Só é permitido repetir nome se for dependente com Responsável preenchido.`;
        if (!matchedClient) matchedClient = c;
      }
    }
  }

  return {
    isDuplicate: Boolean(errorName || errorCpf),
    errorName,
    errorCpf,
    matchedClient
  };
};

/**
 * Comparador de listas sincronizadas (Firestore / Delta Sync -> React State).
 * Compara id, _updatedAtMs e updatedAt (inclusive quando apenas um lado tem carimbo)
 * para garantir que nenhuma edição vinda da nuvem seja descartada silenciosamente.
 */
export const areDataListsEqual = (a, b) => {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const itemA = a[i];
    const itemB = b[i];
    if (itemA === itemB) continue;
    if (!itemA || !itemB) return false;
    const idA = itemA.id || itemA._id;
    const idB = itemB.id || itemB._id;
    if (idA !== idB) return false;
    const msA = Number(itemA._updatedAtMs || 0);
    const msB = Number(itemB._updatedAtMs || 0);
    if (msA !== msB) return false;
    const upA = String(itemA.updatedAt || itemA.updated_at || itemA.dataHora || '');
    const upB = String(itemB.updatedAt || itemB.updated_at || itemB.dataHora || '');
    if (upA !== upB) return false;
    if (!msA && !upA) {
      try {
        if (JSON.stringify(itemA) !== JSON.stringify(itemB)) return false;
      } catch {
        return false;
      }
    }
  }
  return true;
};

