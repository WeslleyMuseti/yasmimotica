import React, { useMemo } from 'react';
import { resolveOSUnit, resolveOSFinancials, resolveDistinctResponsible, enforceCityOSPrefix } from '../reparcelamentoUtils';

export { resolveOSUnit };

const parseCurrencyPrint = (val) => {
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
  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
};

const formatCurrencyPrint = (val) => {
  if (val === null || val === undefined || val === '') return '0,00';
  const num = parseCurrencyPrint(val);
  return isNaN(num) ? '0,00' : num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const formatDatePrint = (dStr) => {
  if (!dStr) return 'Não definida';
  if (dStr instanceof Date) {
    return isNaN(dStr.getTime()) ? 'Não definida' : dStr.toLocaleDateString('pt-BR');
  }
  const str = String(dStr).trim();
  if (!str) return 'Não definida';
  if (str.includes('/')) return str;
  const parts = str.split('T')[0].split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return str;
};

const isPlaceholderBeneficiary = (val) => /^benefici[aá]rio\s+[oó]culos/i.test(String(val || '').trim());

const SingleOSSheet = ({ osData, clientData, isMulti = false, index = 1, total = 1 }) => {
  const clientRegistration = {
    ...(osData?.clientData || {}),
    ...(osData?.matchedClient || {}),
    ...(clientData || {})
  };
  const osSource = {
    ...(osData?.raw || {}),
    ...(osData || {})
  };
  const safeClient = {
    ...clientRegistration,
    ...(osData?.raw || {})
  };

  const rawOsNumberCheck = String(osSource.numeroOS || osSource['OS DA VENDA'] || osSource['OS'] || osSource['VENDA_OS'] || clientRegistration['OS DA VENDA'] || clientRegistration['OS'] || '').trim();
  const isPrimaryOSNumber = Number(osSource.osIndex) === 1 || /-\s*1$/.test(rawOsNumberCheck) || (isMulti && index === 1);
  const rawFpCheck = String(osSource.formasPagamento || osSource.formaPagamento || osSource.FORMAS_PAGAMENTO || osSource.FORMA_PAGTO || '').toLowerCase();
  const isCortesiaRaw = Boolean(
    osSource.isCortesia === true ||
    osSource.CORTESIA === true ||
    String(osSource.TIPO_DESCONTO || osSource.tipo_desconto || osSource.descontoTipo || '').toUpperCase() === 'CORTESIA' ||
    rawFpCheck.includes('cortesia') ||
    rawFpCheck.includes('voucher 100%') ||
    rawFpCheck.includes('desconto 100%')
  );
  const isSecondary = !isPrimaryOSNumber && Boolean(
    osSource.isSecondaryOS ||
    osSource.financeiroUnificado ||
    (isMulti && index > 1 && (!isCortesiaRaw && parseCurrencyPrint(osSource.valorTotal ?? osSource['VALOR TOTAL']) === 0))
  );
  const saleDate = osSource.dataVenda || osSource['DATA  DA VENDA'] || osSource['DATA DA VENDA'] || osSource['DATA_VENDA'] || osSource['Data da Venda'] || osSource['data_venda'] || osSource['DATA'] || osSource['Data'] || '';
  const saleTime = (() => {
    const direct = osSource.hora || osSource.HORA || '';
    if (direct) return String(direct).trim();
    const dh = String(osSource.DATA_HORA || osSource.dataHora || '').trim();
    if (dh.includes('T')) {
      const d = new Date(dh);
      if (!isNaN(d.getTime())) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    }
    if (dh.includes(':')) return dh.split(/\s+/)[1] || '';
    if (typeof saleDate === 'string' && saleDate.includes(':')) return saleDate.split(/\s+/)[1] || '';
    return '';
  })();
  const osDataEntrega = osSource.dataEntrega || osSource.dtEntrega || osSource['PREVISAO_ENTREGA'] || osSource['DATA_ENTREGA'] || osSource['DATA ENTREGA ÓCULOS'] || osSource['Previsão Entrega'] || '';
  const osObservacoes = String(osSource.observacoes ?? osSource['OBSERVACOES'] ?? osSource['OBS'] ?? osSource['Observações'] ?? '').trim();

  // ─── UNIDADE DA LOJA ONDE A OS FOI EMITIDA ───────────────────────
  const osUnit = resolveOSUnit(osSource, clientRegistration);

  // ─── DADOS COMPLETOS DO CLIENTE TITULAR ─────────────────────────
  const pickRealName = (...candidates) => {
    for (const c of candidates) {
      const s = String(c || '').trim();
      if (s && !isPlaceholderBeneficiary(s)) return s;
    }
    return 'Cliente';
  };
  const clientName = pickRealName(
    osSource['TITULAR_NOME'],
    osSource['TITULAR_COMPRA'],
    osSource['COMPRADOR_NOME'],
    osSource['nomeCliente'],
    osSource['CLIENTE'],
    osSource['NOME CLIENTE'],
    osSource.clientName,
    clientRegistration['TITULAR_NOME'],
    clientRegistration['Nome Completo'],
    clientRegistration['NOME'],
    clientRegistration['CLIENTE'],
    clientRegistration['Nome']
  );
  const clientZap = safeClient['WhatsApp'] || safeClient['TELEFONE'] || safeClient['Telefone'] || safeClient['Celular'] || safeClient['FONE'] || safeClient['Telefone Cliente'] || 'Não informado';
  const clientCpf = safeClient['CPF / CNPJ'] || safeClient['CPF'] || safeClient['CNPJ'] || safeClient['CLIENTE_CPF'] || safeClient['Cpf'] || osData.clientCPF || 'Não informado';
  const clientRg = safeClient['RG'] || safeClient['rg'] || safeClient['Rg'] || osData.rg || '';
  const clientNascRaw = safeClient['Data de Nascimento'] || safeClient['DATA_NASCIMENTO'] || safeClient['Nascimento'] || safeClient['Dt. Nasc'] || safeClient['dataNascimento'] || '';
  const clientNasc = clientNascRaw ? formatDatePrint(clientNascRaw) : '';
  const clientEmail = safeClient['E-mail'] || safeClient['Email'] || safeClient['EMAIL'] || safeClient['email'] || '';
  const clientCep = safeClient['CEP'] || safeClient['Cep'] || safeClient['cep'] || '';
  
  const rua = safeClient['Rua'] || safeClient['RUA'] || safeClient['ENDEREÇO'] || safeClient['ENDERECO'] || safeClient['Endereço'] || safeClient['LOGRADOURO'] || safeClient['rua'] || '';
  const num = safeClient['Número'] || safeClient['NUMERO'] || safeClient['Numero'] || safeClient['numero'] || '';
  const bairro = safeClient['Bairro'] || safeClient['BAIRRO'] || safeClient['bairro'] || '';
  const rawClientCid = String(safeClient['Cidade'] || safeClient['CIDADE'] || safeClient['cidade'] || '').trim();
  const cidade = /extern/i.test(rawClientCid) ? '' : (rawClientCid || (/extern/i.test(osUnit) ? '' : osUnit));
  const estado = safeClient['Estado'] || safeClient['ESTADO'] || safeClient['UF'] || safeClient['estado'] || 'SP';
  
  const addressParts = [
    rua && num ? `${rua}, nº ${num}` : (rua || (num ? `Nº ${num}` : '')),
    bairro ? `Bairro ${bairro}` : '',
    cidade ? `${cidade}/${estado}` : estado,
    clientCep ? `CEP ${clientCep}` : ''
  ].filter(Boolean);
  const clientAddress = addressParts.length > 0 ? addressParts.join(' - ') : 'Não informado';

  // Referências Pessoais do Titular
  const formatRef = (name, phone, kin) => {
    const parts = [];
    if (name) parts.push(name);
    if (phone) parts.push(phone);
    if (kin) parts.push(`(${kin})`);
    return parts.join(' ').trim();
  };

  const clientRef1 = formatRef(
    safeClient['Nome Referência 1'] || safeClient['Nome Ref. 1'] || safeClient['NOME_REF_1'],
    safeClient['Referência 1'] || safeClient['Ref. 1'] || safeClient['REF_1'] || safeClient['TELEFONE_REF_1'],
    safeClient['Parentesco Ref. 1'] || safeClient['Parentesco 1'] || safeClient['PARENTESCO_1']
  );
  const clientRef2 = formatRef(
    safeClient['Nome Referência 2'] || safeClient['Nome Ref. 2'] || safeClient['NOME_REF_2'],
    safeClient['Referência 2'] || safeClient['Ref. 2'] || safeClient['REF_2'] || safeClient['TELEFONE_REF_2'],
    safeClient['Parentesco Ref. 2'] || safeClient['Parentesco 2'] || safeClient['PARENTESCO_2']
  );

  const clientInstagram = osSource['Instagram'] || osSource['INSTAGRAM'] || osSource['instagram'] || safeClient['Instagram'] || safeClient['INSTAGRAM'] || safeClient['instagram'] || '';
  const clientFacebook = osSource['Facebook'] || osSource['FACEBOOK'] || osSource['facebook'] || safeClient['Facebook'] || safeClient['FACEBOOK'] || safeClient['facebook'] || '';
  const clientTikTok = osSource['TikTok'] || osSource['TIKTOK'] || osSource['tiktok'] || safeClient['TikTok'] || safeClient['TIKTOK'] || safeClient['tiktok'] || '';

  // Beneficiário / Paciente (declarado ANTES de hasDistinctResp para eliminar qualquer Temporal Dead Zone)
  const rawBeneficiaryName = String(
    osData.nomePessoa || 
    osData.pacienteNome ||
    osData.PACIENTE || 
    osData.NOME_BENEFICIARIO || 
    osData.CLIENTE_BENEFICIARIO || 
    osData.beneficiario || 
    safeClient.pacienteNome ||
    safeClient.PACIENTE ||
    safeClient.NOME_BENEFICIARIO ||
    safeClient.nomePessoa ||
    ''
  ).trim();
  const beneficiaryName = isPlaceholderBeneficiary(rawBeneficiaryName) ? '' : rawBeneficiaryName;

  // ─── DADOS COMPLETOS DO RESPONSÁVEL LEGAL ─────────────────────
  const resolvedResp = resolveDistinctResponsible(osSource, clientRegistration);
  const respName = resolvedResp.respName;
  const respCpf = resolvedResp.respCpf;
  const regRespName = String(
    clientRegistration['Responsável Nome'] ||
    clientRegistration['Responsável Legal'] ||
    clientRegistration['RESPONSAVEL_LEGAL'] ||
    clientRegistration['RESPONSAVEL_NOME'] ||
    clientRegistration['responsavelNome'] ||
    ''
  ).trim();
  const isSameRespAsRegistration = Boolean(
    respName && regRespName && respName.trim().toLowerCase() === regRespName.toLowerCase()
  );
  const respSrc = isSameRespAsRegistration ? { ...clientRegistration, ...osSource } : osSource;
  const respRg = respSrc['Responsável RG'] || respSrc['RESPONSAVEL_RG'] || respSrc['RG Responsável'] || respSrc['responsavelRg'] || '';
  const respNascRaw = respSrc['Responsável Data de Nascimento'] || respSrc['RESPONSAVEL_DATA_NASCIMENTO'] || respSrc['Nascimento Responsável'] || respSrc['responsavelNascimento'] || '';
  const respNasc = respNascRaw ? formatDatePrint(respNascRaw) : '';
  const respZap = respSrc['Responsável WhatsApp'] || respSrc['RESPONSAVEL_WHATSAPP'] || respSrc['RESPONSAVEL_TELEFONE'] || respSrc['WhatsApp Responsável'] || respSrc['Telefone Responsável'] || respSrc['responsavelWhatsApp'] || '';

  // 🛡️ Exibe Responsável Legal sempre que houver um responsável distinto do cliente titular
  const hasDistinctResp = Boolean(
    respName && 
    (!clientName || respName.trim().toLowerCase() !== clientName.trim().toLowerCase())
  );

  const respRua = respSrc['Responsável Rua'] || respSrc['RESPONSAVEL_RUA'] || '';
  const respNum = respSrc['Responsável Número'] || respSrc['RESPONSAVEL_NUMERO'] || '';
  const respBairro = respSrc['Responsável Bairro'] || respSrc['RESPONSAVEL_BAIRRO'] || '';
  const respCidade = respSrc['Responsável Cidade'] || respSrc['RESPONSAVEL_CIDADE'] || '';
  const respEstado = respSrc['Responsável Estado'] || respSrc['RESPONSAVEL_ESTADO'] || '';
  const respCep = respSrc['Responsável CEP'] || respSrc['RESPONSAVEL_CEP'] || '';

  const respAddressParts = [
    respRua && respNum ? `${respRua}, nº ${respNum}` : (respRua || (respNum ? `Nº ${respNum}` : '')),
    respBairro ? `Bairro ${respBairro}` : '',
    (respCidade || respEstado) ? `${respCidade || ''}${respEstado ? `/${respEstado}` : ''}` : '',
    respCep ? `CEP ${respCep}` : ''
  ].filter(Boolean);
  const respAddress = respAddressParts.length > 0 ? respAddressParts.join(' - ') : '';

  const respRef1 = formatRef(
    respSrc['Responsável Nome Referência 1'] || respSrc['Responsável Nome Ref. 1'] || respSrc['RESPONSAVEL_NOME_REF_1'],
    respSrc['Responsável Referência 1'] || respSrc['Responsável Ref. 1'] || respSrc['RESPONSAVEL_REF_1'] || respSrc['RESPONSAVEL_TELEFONE_REF_1'],
    respSrc['Responsável Parentesco Ref. 1'] || respSrc['RESPONSAVEL_PARENTESCO_1']
  );
  const respRef2 = formatRef(
    respSrc['Responsável Nome Referência 2'] || respSrc['Responsável Nome Ref. 2'] || respSrc['RESPONSAVEL_NOME_REF_2'],
    respSrc['Responsável Referência 2'] || respSrc['Responsável Ref. 2'] || respSrc['RESPONSAVEL_REF_2'] || respSrc['RESPONSAVEL_TELEFONE_REF_2'],
    respSrc['Responsável Parentesco Ref. 2'] || respSrc['RESPONSAVEL_PARENTESCO_2']
  );

  const respInstagram = respSrc['Responsável Instagram'] || respSrc['RESPONSAVEL_INSTAGRAM'] || '';
  const respFacebook = respSrc['Responsável Facebook'] || respSrc['RESPONSAVEL_FACEBOOK'] || '';
  const respTikTok = respSrc['Responsável TikTok'] || respSrc['RESPONSAVEL_TIKTOK'] || '';

  // Valores canônicos com suporte total à regra de consistência financeira universal
  const resolvedFin = useMemo(() => {
    return resolveOSFinancials(osSource, clientRegistration);
  }, [osData, clientData]);

  const displayTotal = isSecondary ? '0,00' : resolvedFin.totalFmt;
  const displayEntrada = isSecondary ? '0,00' : resolvedFin.entradaFmt;
  const displayRestante = isSecondary ? '0,00' : resolvedFin.restanteFmt;
  const isCortesiaOS = !isSecondary && Boolean(resolvedFin.isCortesia);
  const isVoucherFullOS = !isSecondary && Boolean(resolvedFin.isVoucherFullDiscount);
  const displaySubtotalNum = isSecondary ? 0 : (resolvedFin.subtotal || 0);
  const displayDescontoNum = isSecondary ? 0 : (resolvedFin.desconto || 0);
  const displayDescontoVoucherNum = isSecondary ? 0 : (resolvedFin.descontoVoucher || 0);
  const displayDescontoTotalNum = isSecondary ? 0 : (resolvedFin.descontoTotal || 0);
  const displayDescontoPct = isSecondary ? 0 : (resolvedFin.descontoPercentual || 0);
  const displayTrocoNum = isSecondary ? 0 : parseCurrencyPrint(osSource.trocoTotal ?? osSource.TROCO ?? osSource.TROCO_TOTAL ?? 0);
  const activeVoucherCode = (osSource.voucherRemoved || isCortesiaOS) ? '' : String(osSource.voucher || osSource.VOUCHER || '').trim();
  const rawDisplayOSNumber = String(osSource.numeroOS || osSource['OS DA VENDA'] || osSource['OS'] || osSource['VENDA_OS'] || clientRegistration['OS DA VENDA'] || clientRegistration['OS'] || '---').replace(/^#+/, '').trim();
  const displayOSNumber = (rawDisplayOSNumber && rawDisplayOSNumber !== '---')
    ? enforceCityOSPrefix(rawDisplayOSNumber, osUnit, [], { preserveExistingValidFormat: true, neverResetToSequence: true })
    : '---';

  // ─── PADRÃO DE ITENS DO PEDIDO (PRODUTOS & SERVIÇOS) ─────────────
  const orderItems = useMemo(() => {
    const totalSaleNum = parseCurrencyPrint(displayTotal);
    const valArmacao = parseCurrencyPrint(osSource.valorArmacao || osSource['VALOR ARMAÇÃO'] || osSource['VALOR_ARMACAO'] || 0);
    const valLente = parseCurrencyPrint(osSource.valorLente || osSource['VALOR LENTE'] || osSource['VALOR_LENTE'] || 0);

    const rawGeneralDetails = String(osData.detalhes || osData.detalhesProduto || osData.raw?.['DETALHES'] || osData.raw?.['detalhes'] || osData.raw?.['DETALHE DO PRODUTO'] || osData.raw?.['DETALHES DO PRODUTO'] || osData.raw?.['DETALHES_PRODUTO'] || '').trim();
    const rawOsObs = String(osData.observacoes || osData['OBSERVACOES'] || osData.raw?.['OBSERVACOES'] || '').trim();
    const generalDetails = (
      rawGeneralDetails &&
      !/^venda\s+caixa\s+pdv\s*:/i.test(rawGeneralDetails) &&
      (!rawOsObs || rawGeneralDetails.toLowerCase() !== rawOsObs.toLowerCase())
    ) ? rawGeneralDetails : '';

    // Medidas técnicas da armação para laboratório (apenas desta OS, sem puxar armação antiga do cliente)
    const frameSpecs = [];
    const pAro = osSource.ponteAro || osSource.PONTE_ARO || '';
    const dMaior = osSource.diagonalMaior || osSource.DIAGONAL_MAIOR || '';
    const aVert = osSource.alturaVertical || osSource.ALTURA_VERTICAL || '';
    const pte = osSource.ponte || osSource.PONTE || '';
    const ar = osSource.aro || osSource.ARO || '';
    if (pAro) frameSpecs.push(`Ponte+Aro: ${pAro}`);
    if (dMaior) frameSpecs.push(`Diag. Maior: ${dMaior}`);
    if (aVert) frameSpecs.push(`Alt. Vert: ${aVert}`);
    if (pte) frameSpecs.push(`Ponte: ${pte}`);
    if (ar) frameSpecs.push(`Aro: ${ar}`);
    const frameSpecsStr = frameSpecs.length > 0 ? `Medidas: ${frameSpecs.join(' | ')}` : '';

    // 1. Se houver array de itens explícito vindo do PDV ou OS (sem puxar itens antigos de outra compra do cliente)
    let rawItens = osSource.itens || [];
    if (!Array.isArray(rawItens) || rawItens.length === 0) {
      if (typeof osSource.ITENS_JSON === 'string') {
        try { rawItens = JSON.parse(osSource.ITENS_JSON); } catch (e) {}
      }
    }
    if (typeof rawItens === 'string' && rawItens.trim().startsWith('[')) {
      try { rawItens = JSON.parse(rawItens); } catch (e) {}
    }

    // 🛡️ Se a OS foi editada e a Armação/Lente editadas divergem do array antigo `itens` do carrinho do PDV,
    // ignora o `itens` obsoleto para imprimir exatamente os produtos, detalhes e valores editados da OS!
    if (Array.isArray(rawItens) && rawItens.length > 0 && (osSource.DATA_EDICAO || osSource.FOI_AJUSTADA)) {
      const editedArm = String(osSource.armacao || osSource['ARMAÇÃO'] || '').trim().toLowerCase();
      const editedLen = String(osSource.lente || osSource['LENTE'] || '').trim().toLowerCase();
      const itemNames = rawItens
        .filter(Boolean)
        .map(it => String(typeof it === 'string' ? it : (it.nome || it.produto || it.PRODUTO || '')).trim().toLowerCase());
      const missingEditedArm = Boolean(editedArm && !itemNames.some(n => n.includes(editedArm) || editedArm.includes(n)));
      const missingEditedLen = Boolean(editedLen && !itemNames.some(n => n.includes(editedLen) || editedLen.includes(n)));
      if (missingEditedArm || missingEditedLen) {
        rawItens = [];
      }
    }

    if (Array.isArray(rawItens) && rawItens.length > 0) {
      const mapped = rawItens.filter(Boolean).map(item => {
        if (typeof item === 'string') {
          return {
            tipo: 'Produto',
            nome: item,
            detalhes: '',
            qtd: 1,
            precoUnit: 0,
            total: 0
          };
        }
        let tipo = 'Produto';
        if (item.type === 'armacoes' || item.tipo === 'armacoes') tipo = 'Armação';
        else if (item.type === 'lentes' || item.tipo === 'lentes') tipo = 'Lente Oftálmica';
        else if (item.type === 'brindes' || item.tipo === 'brindes') tipo = 'Brinde / Cortesia';
        else if (item.type === 'avulso' || item.tipo === 'avulso') tipo = 'Serviço / Avulso';

        const extraDetails = [];
        if (item.detalhes) extraDetails.push(String(item.detalhes));
        if (item.cor && !extraDetails.some(d => String(d).toLowerCase().includes(String(item.cor).toLowerCase()))) {
          extraDetails.push(`Cor: ${item.cor}`);
        }
        if (item.tratamento && !extraDetails.some(d => String(d).toLowerCase().includes(String(item.tratamento).toLowerCase()))) {
          extraDetails.push(`Tratamento: ${item.tratamento}`);
        }
        if (item.material && !extraDetails.some(d => String(d).toLowerCase().includes(String(item.material).toLowerCase()))) {
          extraDetails.push(`Material: ${item.material}`);
        }
        const refCode = item.referenciaSku || item.ref || item.sku || item.codigo;
        if (refCode && !extraDetails.some(d => String(d).toLowerCase().includes(String(refCode).toLowerCase()))) {
          extraDetails.push(`Ref: ${refCode}`);
        }
        if (item.descricao && item.descricao !== item.nome && !extraDetails.some(d => String(d).toLowerCase().includes(String(item.descricao).toLowerCase()))) {
          extraDetails.push(String(item.descricao));
        }
        if (item.observacoes && !extraDetails.some(d => String(d).toLowerCase().includes(String(item.observacoes).toLowerCase()))) {
          extraDetails.push(String(item.observacoes));
        }
        if ((tipo === 'Armação' || item.type === 'armacoes' || item.tipo === 'armacoes' || /arma[cç][aã]o/i.test(String(item.nome || item.descricao || ''))) && frameSpecsStr) {
          if (!frameSpecs[0] || !extraDetails.some(d => String(d).includes(frameSpecs[0]))) {
            extraDetails.push(frameSpecsStr);
          }
        }
        if (extraDetails.length === 0 && generalDetails && tipo !== 'Brinde / Cortesia' && tipo !== 'Serviço / Avulso' && (rawItens.length === 1 || tipo === 'Armação' || tipo === 'Lente Oftálmica')) {
          extraDetails.push(String(generalDetails));
        }

        const precoUnit = tipo === 'Brinde / Cortesia' ? 0 : parseCurrencyPrint(item.preco ?? item.valor ?? item.PRECO ?? item.VALOR ?? item.preco_venda ?? item.PRECO_VENDA ?? 0);
        const qtd = Number(item.qtd || item.quantidade || item.QTD) || 1;
        const total = qtd * precoUnit;
        return {
          tipo,
          nome: String(item.nome || item.descricao || 'Produto do Pedido'),
          detalhes: extraDetails.join(' | '),
          qtd,
          precoUnit,
          total
        };
      });

      // Se só houver 1 item e ele não tiver preço explícito, atribui o valor total da venda ao produto
      if (mapped.length === 1 && mapped[0].total === 0 && totalSaleNum > 0) {
        mapped[0].precoUnit = totalSaleNum;
        mapped[0].total = totalSaleNum;
      }
      return mapped;
    }

    // 2. Monta a partir dos campos estruturados de Armação e Lente (sem puxar produto antigo do cliente nem duplicar lente na armação)
    const items = [];
    const hasOwnProductsOnOS = Boolean(
      osSource.armacao || osSource['ARMAÇÃO'] || osSource['ARMACAO'] ||
      osSource.lente || osSource['LENTE'] || osSource.produto || osSource['PRODUTO']
    );
    const rawArmacaoNome = String(osSource.armacao || osSource['ARMAÇÃO'] || osSource['ARMACAO'] || (!hasOwnProductsOnOS ? (safeClient['Armação'] || safeClient['Modelo de Armação'] || '') : '')).trim();
    const rawLenteNome = String(osSource.lente || osSource['LENTE'] || (!hasOwnProductsOnOS ? (safeClient['Lente'] || safeClient['Marca de Lente'] || '') : '')).trim();
    const isDuplicateLensInFrame = Boolean(
      rawArmacaoNome && rawLenteNome &&
      rawArmacaoNome.toLowerCase() === rawLenteNome.toLowerCase()
    );
    const armacaoNome = isDuplicateLensInFrame ? '' : rawArmacaoNome;
    const lenteNome = rawLenteNome;

    if (armacaoNome && armacaoNome !== 'Não informada') {
      const extra = [];
      const cor = osSource.cor || osSource['COR'] || osSource['Cor'] || '';
      if (cor) extra.push(`Cor: ${cor}`);
      const mat = osSource.materialArmacao || osSource['MATERIAL_ARMACAO'] || (!lenteNome ? (osSource.material || osSource['MATERIAL'] || osSource['Material'] || '') : '');
      if (mat) extra.push(`Material: ${mat}`);
      const ref = osSource.referenciaSku || osSource['REFERENCIA_SKU'] || osSource['CODIGO'] || '';
      if (ref) extra.push(`Ref: ${ref}`);
      const detArm = osSource.detalhesArmacao || osSource['DETALHES_ARMACAO'];
      if (detArm) extra.push(detArm);
      if (frameSpecsStr) extra.push(frameSpecsStr);
      if (generalDetails && !lenteNome) {
        extra.push(generalDetails);
      }
      items.push({
        tipo: 'Armação',
        nome: armacaoNome,
        detalhes: extra.join(' | '),
        qtd: 1,
        precoUnit: valArmacao > 0 ? valArmacao : null,
        total: valArmacao > 0 ? valArmacao : null
      });
    }

    if (lenteNome && lenteNome !== 'Não informada') {
      const extra = [];
      const trat = osSource.tratamento || osSource['TRATAMENTO'] || osSource['Tratamento'] || '';
      if (trat) extra.push(`Tratamento: ${trat}`);
      const mat = osSource.materialLente || osSource.material || osSource['MATERIAL'] || osSource['Material'] || '';
      if (mat) extra.push(`Material: ${mat}`);
      const tipoL = osSource.tipoLente || osSource['TIPO_LENTE'] || '';
      if (tipoL) extra.push(`Tipo: ${tipoL}`);
      const detLente = osSource.detalhesLente || osSource['DETALHES_LENTE'];
      if (detLente) extra.push(detLente);
      if (!armacaoNome && frameSpecsStr) extra.push(frameSpecsStr);
      if (generalDetails && !extra.includes(generalDetails)) {
        extra.push(generalDetails);
      }
      items.push({
        tipo: 'Lente Oftálmica',
        nome: lenteNome,
        detalhes: extra.join(' | '),
        qtd: 1,
        precoUnit: valLente > 0 ? valLente : null,
        total: valLente > 0 ? valLente : null
      });
    }

    if (items.length === 0 && (osSource.produto || osSource['PRODUTO'])) {
      const extra = [];
      if (generalDetails) extra.push(generalDetails);
      const ref = osSource.referenciaSku || osSource['REFERENCIA_SKU'] || osSource['CODIGO'];
      if (ref) extra.push(`Ref: ${ref}`);
      const cor = osSource.cor || osSource['COR'] || osSource['Cor'];
      if (cor) extra.push(`Cor: ${cor}`);
      const trat = osSource.tratamento || osSource['TRATAMENTO'] || osSource['Tratamento'];
      if (trat) extra.push(`Tratamento: ${trat}`);
      const mat = osSource.material || osSource['MATERIAL'] || osSource['Material'];
      if (mat) extra.push(`Material: ${mat}`);

      items.push({
        tipo: 'Óculos Completo',
        nome: osSource.produto || osSource['PRODUTO'],
        detalhes: extra.join(' | '),
        qtd: 1,
        precoUnit: totalSaleNum > 0 ? totalSaleNum : null,
        total: totalSaleNum > 0 ? totalSaleNum : null
      });
    }

    // Se temos 1 item e ele não possui total explícito, atribui o valor da venda
    if (items.length === 1 && (!items[0].total || items[0].total === 0) && totalSaleNum > 0) {
      items[0].precoUnit = totalSaleNum;
      items[0].total = totalSaleNum;
    } else if (items.length === 2 && (!items[0].total && !items[1].total) && totalSaleNum > 0) {
      // Pacote completo (Armação + Lente) vendido conjuntamente pelo valor total da venda
      items[0].precoUnit = 0;
      items[0].total = 0;
      items[0].isPacoteIncluso = true;
      items[1].precoUnit = totalSaleNum;
      items[1].total = totalSaleNum;
      items[1].isPacotePrincipal = true;
    }

    return items;
  }, [osData, safeClient, displayTotal]);

  const hasItemPrices = true; // As colunas de valor do produto/venda sempre são exibidas conforme especificação

  // ─── CRONOGRAMA DE PARCELAS DO BOLETO ─────────────────────
  const installmentsList = useMemo(() => {
    if (isSecondary) return [];
    let p = osSource.parcelas;
    if (typeof p === 'string') {
      try { p = JSON.parse(p); } catch (e) {}
    }
    if (!Array.isArray(p) && osSource.PARCELAS_JSON) {
      try { p = JSON.parse(osSource.PARCELAS_JSON); } catch (e) {}
    }
    if (Array.isArray(p) && p.length > 0) {
      return p;
    }
    return [];
  }, [osData, isSecondary]);

  // ─── RESOLUÇÃO DO MÉTODO DE PAGAMENTO DA ENTRADA E DO RESTANTE ────────
  const { resolvedFormaEntrada, resolvedFormaRestante } = useMemo(() => {
    if (isSecondary) return { resolvedFormaEntrada: '', resolvedFormaRestante: '' };
    const rawFP = String(osSource.formasPagamento || osSource.formaPagamento || osSource['FORMAS_PAGAMENTO'] || osSource['FORMA_PAGTO'] || '');
    const explicitEntrada = String(osSource.formaPagamentoEntrada || osSource.FORMA_ENTRADA || '').trim();
    const explicitRestante = String(osSource.formaPagamentoRestante || osSource.FORMA_RESTANTE || '').trim();

    const entradaNum = resolvedFin.entrada;
    const restanteNum = resolvedFin.restante;

    let entMethod = explicitEntrada;
    let restMethod = explicitRestante;

    const lines = rawFP.split(/\n|\s*\+\s*/).map(s => s.trim()).filter(Boolean);

    if (!entMethod && entradaNum > 0) {
      const entLines = lines.filter(l => !/boleto|carn[eê]|restante|falta|a pagar/i.test(l));
      const detected = [];
      entLines.forEach(l => {
        if (/pix/i.test(l) && !detected.includes('PIX')) detected.push('PIX');
        else if (/d[eé]bito/i.test(l) && !detected.includes('Cartão de Débito')) detected.push('Cartão de Débito');
        else if (/cr[eé]dito/i.test(l) && !detected.includes('Cartão de Crédito')) detected.push('Cartão de Crédito');
        else if (/dinheiro/i.test(l) && !detected.includes('Dinheiro')) detected.push('Dinheiro');
      });
      entMethod = detected.join(' + ');
    }

    if (!restMethod && restanteNum > 0) {
      if (installmentsList.length > 0 || /boleto|carn[eê]/i.test(rawFP)) {
        restMethod = installmentsList.length > 1 ? `Boleto (${installmentsList.length}x)` : 'Boleto';
      } else {
        const restLines = lines.filter(l => /restante|falta|na retirada|na entrega|a pagar/i.test(l));
        const detectedRest = [];
        restLines.forEach(l => {
          const xMatch = l.match(/(\d+)x/i);
          const xSuffix = xMatch && parseInt(xMatch[1], 10) > 1 ? ` (${xMatch[1]}x)` : '';
          if (/pix/i.test(l)) detectedRest.push('PIX');
          else if (/cr[eé]dito/i.test(l)) detectedRest.push(`Cartão de Crédito${xSuffix}`);
          else if (/d[eé]bito/i.test(l)) detectedRest.push('Cartão de Débito');
          else if (/dinheiro/i.test(l)) detectedRest.push('Dinheiro');
          else if (/combinar|retirada|entrega/i.test(l)) detectedRest.push('A Combinar na Retirada');
        });
        restMethod = [...new Set(detectedRest)].join(' + ');
      }
    }

    return {
      resolvedFormaEntrada: entMethod,
      resolvedFormaRestante: restMethod
    };
  }, [osData, safeClient, installmentsList]);

  // ─── PARSER E FORMATAÇÃO ORGANIZADA DAS FORMAS DE PAGAMENTO ────────
  const paymentMethodsList = useMemo(() => {
    if (isSecondary) return [];
    const rawFP = osSource.formasPagamento || osSource.formaPagamento || osSource['FORMAS_PAGAMENTO'] || osSource['FORMA_PAGTO'] || osSource['MEIO_PAGAMENTO'] || '';
    const entradaNum = resolvedFin.entrada;
    const restanteNum = resolvedFin.restante;

    if (!rawFP && installmentsList.length === 0 && !resolvedFormaEntrada && !resolvedFormaRestante) {
      return ['À Vista / Conforme Lançamento'];
    }

    // Limpeza de prefixos redundantes e normalização para 'Boleto'
    let text = String(rawFP)
      .replace(/(?:FORMA DE PAGAMENTO|FORMA_PAGTO|FORMA_PAGAMENTO|MEIO_PAGAMENTO)\s*:\s*/gi, '')
      .replace(/(^|[^\p{L}])Boleto\s*(?:da\s*Loja\s*)?(?:\/|\s+)?\s*Carn[eê]s?(?!\p{L})/gui, '$1Boleto')
      .replace(/(^|[^\p{L}])Carn[eê]s?\s*(?:\/|\s+)?\s*Boleto(?!\p{L})/gui, '$1Boleto')
      .replace(/(^|[^\p{L}])Boleto\s+Banc[aá]rio\s*(?:\/\s*Carn[eê]s?)?(?!\p{L})/gui, '$1Boleto')
      .replace(/(^|[^\p{L}])Boleto\s+da\s+Loja(?!\p{L})/gui, '$1Boleto')
      .replace(/(^|[^\p{L}])Carn[eê]s?(?!\p{L})/gui, '$1Boleto')
      .trim();

    // Divide por quebras de linha ou ' + '
    const parts = text.split(/\n|\s*\+\s*/).map(p => p.trim()).filter(Boolean);
    
    // Desduplicar itens idênticos (ex: se "Dinheiro" foi repetido)
    const unique = [];
    for (const item of parts) {
      if (!unique.includes(item)) {
        unique.push(item);
      }
    }

    if (entradaNum > 0 && resolvedFormaEntrada && unique.length === 0) {
      unique.push(`Entrada (${resolvedFormaEntrada}): R$ ${formatCurrencyPrint(entradaNum)}`);
    }

    if (restanteNum > 0 && resolvedFormaRestante && !unique.some(u => /restante|boleto/i.test(u))) {
      unique.push(`Restante (${resolvedFormaRestante}): R$ ${formatCurrencyPrint(restanteNum)}`);
    }

    if (unique.length === 0 && installmentsList.length > 0) {
      return [`Boleto (${installmentsList.length} parcelas programadas)`];
    }
    
    return unique.length > 0 ? unique : ['À Vista / Conforme Lançamento'];
  }, [osData, safeClient, installmentsList, resolvedFormaEntrada, resolvedFormaRestante]);

  if (!osData) return null;

  return (
    <div className="single-os-sheet-wrapper bg-white text-slate-900 font-sans text-[9px] leading-tight select-none">
      {/* ─── CABEÇALHO COMPACTO DA OS ────────────────────────────── */}
      <div className="border-b-2 border-slate-900 pb-1.5 mb-1.5 flex justify-between items-center">
        <div className="flex items-center gap-2.5">
          <img 
            src="/logo-yasmin.png" 
            alt="Yasmin Ótica" 
            className="h-8 max-w-[130px] object-contain" 
            onError={(e) => {
              e.target.onerror = null;
              e.target.src = "/logo-yasmin-transparent.png";
            }}
          />
          <div className="border-l-2 border-slate-900 pl-2">
            <h1 className="text-sm font-black uppercase tracking-wider text-slate-900 leading-none">YASMIN ÓTICA</h1>
            <p className="text-[8px] font-bold uppercase tracking-widest text-slate-600 mt-0.5">Ordem de Serviço & Comprovante Óptico</p>
          </div>
        </div>

        <div className="text-right">
          <div className="inline-block bg-slate-950 text-white px-2.5 py-0.5 rounded font-black text-xs uppercase tracking-wide">
            OS Nº {displayOSNumber}{isMulti ? ` (${index}/${total})` : ''}
          </div>
            <p className="text-[8.5px] font-bold mt-0.5 text-slate-700">
              {saleDate && <span>Data da Venda: <strong className="text-slate-900">{formatDatePrint(saleDate)}{saleTime ? ` às ${saleTime}` : ''}</strong> | </span>}
              Emissão: {new Date().toLocaleDateString('pt-BR')} | Unidade: {osUnit}
            </p>
          </div>
        </div>

        {/* ─── 1. IDENTIFICAÇÃO DO CLIENTE & RESPONSÁVEL ───────── */}
        <div className="mb-1.5 border border-slate-300 rounded p-1.5 bg-slate-50/50">
          <div className="flex items-center justify-between border-b border-slate-200 pb-0.5 mb-1">
            <h3 className="text-[8.5px] font-black uppercase tracking-wider text-slate-900 flex items-center gap-1">
              1. Identificação do Cliente {hasDistinctResp ? '& Responsável Legal' : ''}
            </h3>
            <span className="text-[7.5px] font-bold text-slate-500 uppercase">Cadastro Oficial Yasmin Ótica</span>
          </div>
          
          {/* Dados do Cliente Titular */}
          <div className="grid grid-cols-4 gap-x-2 gap-y-0.5 text-[8.5px]">
            <p className="col-span-2">
              <strong className="text-slate-600">Cliente Titular:</strong> <span className="font-black uppercase text-slate-900">{clientName}</span>
              {beneficiaryName && beneficiaryName.toLowerCase() !== clientName.toLowerCase() && (
                <span className="ml-2 inline-block bg-fuchsia-100 px-1.5 py-0.2 rounded text-fuchsia-950 border border-fuchsia-300 font-black text-[8px]">
                  Paciente: {beneficiaryName}
                </span>
              )}
            </p>
            <p>
              <strong className="text-slate-600">CPF/CNPJ:</strong> <span className="font-bold text-slate-900">{clientCpf}</span>
            </p>
            <p>
              <strong className="text-slate-600">WhatsApp:</strong> <span className="font-bold text-slate-900">{clientZap}</span>
            </p>
            
            <p className="col-span-2">
              <strong className="text-slate-600">Endereço:</strong> <span className="font-medium text-slate-900">{clientAddress}</span>
            </p>
            <p>
              <strong className="text-slate-600">RG:</strong> <span className="font-medium text-slate-900">{clientRg || '—'}</span>
            </p>
            <p>
              <strong className="text-slate-600">Dt. Nasc:</strong> <span className="font-medium text-slate-900">{clientNasc || '—'}</span>
            </p>

            {(clientEmail || clientInstagram || clientFacebook || clientTikTok) && (
              <p className="col-span-4 text-[7.5px] text-slate-700">
                {clientEmail && <span><strong className="text-slate-600">E-mail:</strong> {clientEmail}</span>}
                {clientInstagram && <span className="ml-2"><strong className="text-slate-600">Insta:</strong> {clientInstagram}</span>}
                {clientFacebook && <span className="ml-2"><strong className="text-slate-600">Face:</strong> {clientFacebook}</span>}
                {clientTikTok && <span className="ml-2"><strong className="text-slate-600">TikTok:</strong> {clientTikTok}</span>}
              </p>
            )}

            {(clientRef1 || clientRef2) && (
              <p className="col-span-4 text-[7.5px] text-slate-700">
                <strong className="text-slate-600">Ref. Pessoais:</strong>{' '}
                {clientRef1 && <span>[1] {clientRef1}</span>}
                {clientRef1 && clientRef2 && <span> | </span>}
                {clientRef2 && <span>[2] {clientRef2}</span>}
              </p>
            )}
          </div>

          {/* Dados Completos do Responsável Legal (se houver e for distinto) */}
          {hasDistinctResp && (
            <div className="mt-1 pt-1 border-t border-slate-200 bg-amber-50/60 p-1 rounded border border-amber-200/80">
              <div className="flex items-center justify-between pb-0.5 mb-0.5 border-b border-amber-200/50">
                <span className="text-[8px] font-black uppercase text-amber-950 tracking-wider">
                  Dados do Responsável Legal (Assina pelo Dependente):
                </span>
                <span className="text-[7px] font-bold text-amber-800 uppercase">Responsável</span>
              </div>
              <div className="grid grid-cols-4 gap-x-2 gap-y-0.5 text-[8px] text-slate-800">
                <p className="col-span-2">
                  <strong className="text-slate-600">Nome:</strong> <span className="font-black uppercase text-slate-900">{respName}</span>
                </p>
                <p>
                  <strong className="text-slate-600">CPF:</strong> <span className="font-bold text-slate-900">{respCpf || '—'}</span>
                </p>
                <p>
                  <strong className="text-slate-600">WhatsApp:</strong> <span className="font-bold text-slate-900">{respZap || '—'}</span>
                </p>

                <p className="col-span-2">
                  <strong className="text-slate-600">Endereço:</strong> <span className="font-medium text-slate-900">{respAddress || clientAddress || 'Mesmo endereço do titular'}</span>
                </p>
                <p>
                  <strong className="text-slate-600">RG:</strong> <span className="font-medium text-slate-900">{respRg || '—'}</span>
                </p>
                <p>
                  <strong className="text-slate-600">Dt. Nasc:</strong> <span className="font-medium text-slate-900">{respNasc || '—'}</span>
                </p>

                {(respRef1 || respRef2) && (
                  <p className="col-span-4 text-[7.5px] text-slate-700">
                    <strong className="text-slate-600">Ref. Responsável:</strong>{' '}
                    {respRef1 && <span>[1] {respRef1}</span>}
                    {respRef1 && respRef2 && <span> | </span>}
                    {respRef2 && <span>[2] {respRef2}</span>}
                  </p>
                )}

                {(respInstagram || respFacebook || respTikTok) && (
                  <p className="col-span-4 text-[7.5px] text-slate-700">
                    <strong className="text-slate-600">Redes Resp.:</strong>{' '}
                    {respInstagram && <span>Insta: {respInstagram} </span>}
                    {respFacebook && <span>Face: {respFacebook} </span>}
                    {respTikTok && <span>TikTok: {respTikTok}</span>}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ─── 2. RECEITA OFTALMOLÓGICA (DIOPTRIA) ───────────────────── */}
        {(() => {
          const hasOwnRx = Boolean(
            osSource.odEsf || osSource['OD_ESF'] || osSource.oeEsf || osSource['OE_ESF'] ||
            osSource.odCil || osSource['OD_CIL'] || osSource.oeCil || osSource['OE_CIL'] ||
            osSource.odEixo || osSource['OD_EIXO'] || osSource.oeEixo || osSource['OE_EIXO'] ||
            osSource.odDnp || osSource['OD_DNP'] || osSource.oeDnp || osSource['OE_DNP'] ||
            osSource.odAlt || osSource['OD_ALT'] || osSource.oeAlt || osSource['OE_ALT'] ||
            osSource.odDp || osSource['OD_DP'] || osSource.oeDp || osSource['OE_DP'] ||
            osSource.odOpa || osSource['OD_OPA'] || osSource.oeOpa || osSource['OE_OPA'] ||
            osSource.odPertoEsf || osSource['OD_PERTO_ESF'] || osSource.oePertoEsf || osSource['OE_PERTO_ESF'] ||
            osSource.adicao || osSource['ADICAO'] || osSource['Adição']
          );
          const hasOnlyFrameOnOS = Boolean(
            (osSource.armacao || osSource['ARMAÇÃO'] || osSource['ARMACAO']) &&
            !(osSource.lente || osSource['LENTE'])
          );
          const hasOnlyAccessoryOrService = Boolean(
            orderItems.length > 0 && orderItems.every(it => /produto|brinde|servi[cç]o|acess[oó]rio/i.test(String(it.tipo || '')) && !/lente|arma[cç][aã]o/i.test(String(it.nome || '')))
          );
          const allowClientRxFallback = !hasOwnRx && !hasOnlyFrameOnOS && !hasOnlyAccessoryOrService;
          const rx = (camel, upper, altUpper) =>
            osSource[camel] || osSource[upper] || (altUpper ? osSource[altUpper] : '') ||
            (allowClientRxFallback ? (safeClient[upper] || safeClient[camel] || (altUpper ? safeClient[altUpper] : '') || '') : '');

          const rxMedico = osSource.medico || osSource['MEDICO'] || osSource['Médico'] || (allowClientRxFallback ? (safeClient['Médico'] || safeClient['MEDICO'] || '') : '');
          const rxAdicao = rx('adicao', 'ADICAO', 'Adição');
          const rxOdEsf = rx('odEsf', 'OD_ESF');
          const rxOdCil = rx('odCil', 'OD_CIL');
          const rxOdEixo = rx('odEixo', 'OD_EIXO');
          const rxOdDnp = rx('odDnp', 'OD_DNP');
          const rxOdAlt = rx('odAlt', 'OD_ALT');
          const rxOdDp = rx('odDp', 'OD_DP');
          const rxOdOpa = rx('odOpa', 'OD_OPA');
          const rxOeEsf = rx('oeEsf', 'OE_ESF');
          const rxOeCil = rx('oeCil', 'OE_CIL');
          const rxOeEixo = rx('oeEixo', 'OE_EIXO');
          const rxOeDnp = rx('oeDnp', 'OE_DNP');
          const rxOeAlt = rx('oeAlt', 'OE_ALT');
          const rxOeDp = rx('oeDp', 'OE_DP');
          const rxOeOpa = rx('oeOpa', 'OE_OPA');
          const rxOdPertoEsf = rx('odPertoEsf', 'OD_PERTO_ESF');
          const rxOdPertoCil = rx('odPertoCil', 'OD_PERTO_CIL');
          const rxOdPertoEixo = rx('odPertoEixo', 'OD_PERTO_EIXO');
          const rxOdPertoDnp = rx('odPertoDnp', 'OD_PERTO_DNP');
          const rxOdPertoAlt = rx('odPertoAlt', 'OD_PERTO_ALT');
          const rxOdPertoDp = rx('odPertoDp', 'OD_PERTO_DP');
          const rxOdPertoOpa = rx('odPertoOpa', 'OD_PERTO_OPA');
          const rxOePertoEsf = rx('oePertoEsf', 'OE_PERTO_ESF');
          const rxOePertoCil = rx('oePertoCil', 'OE_PERTO_CIL');
          const rxOePertoEixo = rx('oePertoEixo', 'OE_PERTO_EIXO');
          const rxOePertoDnp = rx('oePertoDnp', 'OE_PERTO_DNP');
          const rxOePertoAlt = rx('oePertoAlt', 'OE_PERTO_ALT');
          const rxOePertoDp = rx('oePertoDp', 'OE_PERTO_DP');
          const rxOePertoOpa = rx('oePertoOpa', 'OE_PERTO_OPA');
          const showPertoRows = Boolean(rxOdPertoEsf || rxOePertoEsf || rxAdicao || rxOdPertoCil || rxOePertoCil);

          return (
        <div className="mb-1.5 border border-slate-300 rounded p-1.5">
          <div className="flex justify-between items-center border-b border-slate-200 pb-0.5 mb-1">
            <h3 className="text-[8.5px] font-black uppercase tracking-wider text-slate-900">
              2. Prescrição Oftalmológica (Dioptria)
            </h3>
            <div className="flex items-center gap-3 text-[8.5px]">
              <p><strong>Médico / Prescritor:</strong> <span className="font-bold text-slate-900">{rxMedico || 'Não informado'}</span></p>
              <p>
                <strong>Adição (Perto):</strong> <span className="font-black text-slate-950 bg-slate-100 px-1 py-0.5 rounded border border-slate-300">{rxAdicao || '---'}</span>
              </p>
            </div>
          </div>
          
          <table className="w-full text-center border-collapse border border-slate-400 text-[8.5px]">
            <thead>
              <tr className="bg-slate-100 font-black uppercase text-slate-800 text-[8px]">
                <th className="border border-slate-400 py-0.5 px-1 text-left w-24">Visão / Olho</th>
                <th className="border border-slate-400 py-0.5 px-1">Esférico</th>
                <th className="border border-slate-400 py-0.5 px-1">Cilíndrico</th>
                <th className="border border-slate-400 py-0.5 px-1">Eixo</th>
                <th className="border border-slate-400 py-0.5 px-1">DNP</th>
                <th className="border border-slate-400 py-0.5 px-1">Altura</th>
                <th className="border border-slate-400 py-0.5 px-1">DP</th>
                <th className="border border-slate-400 py-0.5 px-1">OPA</th>
              </tr>
            </thead>
            <tbody>
              {/* Longe */}
              <tr className="bg-white">
                <td className="border border-slate-400 py-0.5 px-1 font-black text-left text-slate-900">OD (Longe)</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdEsf || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdCil || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdEixo || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdDnp || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdAlt || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdDp || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdOpa || '---'}</td>
              </tr>
              <tr className="bg-slate-50/70">
                <td className="border border-slate-400 py-0.5 px-1 font-black text-left text-slate-900">OE (Longe)</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOeEsf || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOeCil || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOeEixo || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOeDnp || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOeAlt || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOeDp || '---'}</td>
                <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOeOpa || '---'}</td>
              </tr>
              {/* Perto */}
              {showPertoRows && (
                <>
                  <tr className="bg-amber-50/40">
                    <td className="border border-slate-400 py-0.5 px-1 font-black text-left text-amber-950">OD (Perto)</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdPertoEsf || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdPertoCil || rxOdCil || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdPertoEixo || rxOdEixo || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdPertoDnp || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdPertoAlt || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdPertoDp || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOdPertoOpa || '---'}</td>
                  </tr>
                  <tr className="bg-amber-50/60">
                    <td className="border border-slate-400 py-0.5 px-1 font-black text-left text-amber-950">OE (Perto)</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOePertoEsf || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOePertoCil || rxOeCil || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOePertoEixo || rxOeEixo || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOePertoDnp || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOePertoAlt || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOePertoDp || '---'}</td>
                    <td className="border border-slate-400 py-0.5 px-1 font-bold text-slate-900">{rxOePertoOpa || '---'}</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
          );
        })()}

        {/* ─── 3. PADRÃO DE ITENS DO PEDIDO (PRODUTOS & SERVIÇOS) ────── */}
        <div className="mb-1.5 border border-slate-300 rounded p-1.5">
          <div className="flex justify-between items-center border-b border-slate-200 pb-0.5 mb-1">
            <h3 className="text-[8.5px] font-black uppercase tracking-wider text-slate-900">
              3. Itens do Pedido & Produtos Ópticos
            </h3>
            <span className="text-[8px] font-bold text-slate-500 uppercase">
              Total de Itens: {orderItems.length}
            </span>
          </div>

          <table className="w-full border-collapse border border-slate-300 text-[8.5px]">
            <thead>
              <tr className="bg-slate-100 text-slate-800 uppercase font-black text-[7.5px]">
                <th className="border border-slate-300 py-0.5 px-1.5 text-left">Item / Descrição do Produto & Detalhes</th>
                <th className="border border-slate-300 py-0.5 px-1 text-center w-24">Categoria</th>
                <th className="border border-slate-300 py-0.5 px-1 text-center w-10">Qtd</th>
                <th className="border border-slate-300 py-0.5 px-1 text-right w-20">Unit. (R$)</th>
                <th className="border border-slate-300 py-0.5 px-1.5 text-right w-24">Subtotal / Valor</th>
              </tr>
            </thead>
            <tbody>
              {orderItems.map((item, idx) => (
                <tr key={idx} className={idx % 2 === 0 ? "bg-white" : "bg-slate-50/50"}>
                  <td className="border border-slate-300 py-0.5 px-1.5">
                    <strong className="text-slate-900 font-bold text-[8.5px]">{item.nome}</strong>
                    {item.detalhes && (
                      <span className="text-slate-600 text-[7.5px] block font-medium mt-0.5 leading-snug">
                        🔍 {item.detalhes}
                      </span>
                    )}
                  </td>
                  <td className="border border-slate-300 py-0.5 px-1 text-center text-[7.5px] font-bold text-slate-700 uppercase">
                    {item.tipo}
                  </td>
                  <td className="border border-slate-300 py-0.5 px-1 text-center font-bold text-slate-900">
                    {item.qtd}
                  </td>
                  <td className="border border-slate-300 py-0.5 px-1 text-right text-slate-800 font-mono">
                    {isCortesiaOS
                      ? 'R$ 0,00'
                      : item.precoUnit && item.precoUnit > 0
                      ? formatCurrencyPrint(item.precoUnit)
                      : item.isPacoteIncluso
                      ? 'Incluso no Combo'
                      : item.tipo === 'Brinde / Cortesia'
                      ? 'Cortesia'
                      : (item.precoUnit === 0 ? 'R$ 0,00' : '—')}
                  </td>
                  <td className="border border-slate-300 py-0.5 px-1.5 text-right font-black text-slate-900 font-mono">
                    {isCortesiaOS
                      ? 'R$ 0,00'
                      : item.total && item.total > 0
                      ? `R$ ${formatCurrencyPrint(item.total)}`
                      : item.isPacoteIncluso
                      ? 'R$ 0,00 (Incluso)'
                      : item.tipo === 'Brinde / Cortesia'
                      ? 'R$ 0,00'
                      : (item.total === 0 ? 'R$ 0,00' : '—')}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {!isSecondary && (displayDescontoNum > 0 || displayDescontoVoucherNum > 0 || isCortesiaOS || isVoucherFullOS) && (
                <>
                  {displaySubtotalNum > 0 && (
                    <tr className="bg-slate-50 text-slate-700 border-t border-slate-300">
                      <td colSpan={3} className="text-right py-0.5 px-2 border border-slate-300 text-[8px] font-bold uppercase">
                        Subtotal:
                      </td>
                      <td colSpan={2} className="text-right py-0.5 px-2 border border-slate-300 text-[8.5px] font-bold text-slate-900 font-mono">
                        R$ {formatCurrencyPrint(displaySubtotalNum)}
                      </td>
                    </tr>
                  )}
                  {(isCortesiaOS || displayDescontoNum > 0) && (
                    <tr className="bg-slate-50 text-slate-800 border-t border-slate-200">
                      <td colSpan={3} className="text-right py-0.5 px-2 border border-slate-300 text-[8px] font-bold">
                        <span className="uppercase tracking-wider text-emerald-900 font-black">
                          {isCortesiaOS
                            ? '🎁 Desconto do Produto (Cortesia 100%):'
                            : `Desconto do Produto${displayDescontoPct > 0 ? ` (${displayDescontoPct}%)` : ''}:`}
                        </span>
                      </td>
                      <td colSpan={2} className="text-right py-0.5 px-2 border border-slate-300 text-[8.5px] font-black text-emerald-800 font-mono">
                        - R$ {formatCurrencyPrint(isCortesiaOS ? (displayDescontoTotalNum > 0 ? displayDescontoTotalNum : displaySubtotalNum) : displayDescontoNum)}
                      </td>
                    </tr>
                  )}
                  {!isCortesiaOS && (displayDescontoVoucherNum > 0 || isVoucherFullOS) && (
                    <tr className="bg-emerald-50/40 text-slate-800 border-t border-slate-200">
                      <td colSpan={3} className="text-right py-0.5 px-2 border border-slate-300 text-[8px] font-bold">
                        <span className="uppercase tracking-wider text-emerald-900 font-black">
                          {isVoucherFullOS
                            ? `🎟️ Desconto Voucher 100%${activeVoucherCode ? ` (${activeVoucherCode})` : ''}:`
                            : `🎟️ Desconto Voucher${activeVoucherCode ? ` (${activeVoucherCode})` : ''}:`}
                        </span>
                      </td>
                      <td colSpan={2} className="text-right py-0.5 px-2 border border-slate-300 text-[8.5px] font-black text-emerald-800 font-mono">
                        - R$ {formatCurrencyPrint(displayDescontoVoucherNum > 0 ? displayDescontoVoucherNum : displaySubtotalNum)}
                      </td>
                    </tr>
                  )}
                </>
              )}
              <tr className="bg-slate-100/90 font-black text-slate-950 border-t-2 border-slate-300">
                <td colSpan={3} className="text-right py-1 px-2 border border-slate-300 uppercase text-[8.5px] tracking-wider text-slate-800">
                  {isCortesiaOS
                    ? 'Valor Final da OS (Cortesia):'
                    : isVoucherFullOS
                    ? 'Valor Final da OS (Quitado por Voucher 100%):'
                    : 'Valor do Produto / Total da Venda:'}
                </td>
                <td colSpan={2} className="text-right py-1 px-2 border border-slate-300 text-[10px] font-black text-slate-950 font-mono">
                  R$ {formatCurrencyPrint(displayTotal)}{isCortesiaOS ? ' (CORTESIA)' : isVoucherFullOS ? ' (VOUCHER 100%)' : ''}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* ─── 4. CONDIÇÕES FINANCEIRAS & PAGAMENTO ──────────────────── */}
        <div className="mb-1.5 border border-slate-300 rounded p-1.5">
          <div className="flex justify-between items-center border-b border-slate-200 pb-0.5 mb-1">
            <h3 className="text-[8.5px] font-black uppercase tracking-wider text-slate-900">
              4. Condições Financeiras & Pagamento
            </h3>
            <div className="flex items-center gap-1.5">
              {saleDate && (
                <div className="text-[8.5px] font-bold text-amber-900 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                  Data da Venda: <span className="font-black">{formatDatePrint(saleDate)}{saleTime ? ` às ${saleTime}` : ''}</span>
                </div>
              )}
              <div className="text-[8.5px] font-bold text-rose-800 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                Previsão de Entrega: <span className="font-black">{formatDatePrint(osDataEntrega)}</span>
              </div>
            </div>
          </div>
          
          <div className="grid grid-cols-3 gap-1.5 mb-1.5">
            <div className="border border-slate-800 p-1 text-center rounded bg-slate-50">
              <p className="uppercase text-[7.5px] font-black text-slate-600">
                Valor do Produto / Venda
              </p>
              <p className="font-black text-xs text-slate-950 font-mono">
                R$ {formatCurrencyPrint(displayTotal)}
              </p>
              <span className="text-[6.5px] text-slate-500 font-bold block uppercase mt-0.5">
                {isSecondary
                  ? '(Cobrança Unificada na OS 1)'
                  : isCortesiaOS
                  ? `🎁 CORTESIA 100% (-R$ ${formatCurrencyPrint(displayDescontoTotalNum || displaySubtotalNum)})`
                  : isVoucherFullOS
                  ? `🎟️ VOUCHER 100% (-R$ ${formatCurrencyPrint(displayDescontoTotalNum || displaySubtotalNum)})`
                  : displayDescontoTotalNum > 0
                  ? `Desconto: -R$ ${formatCurrencyPrint(displayDescontoTotalNum)}${displayDescontoPct > 0 ? ` (${displayDescontoPct}%)` : ''}`
                  : 'Valor Total da Venda'}
              </span>
            </div>
            <div className="border border-emerald-700 p-1 text-center rounded bg-emerald-50/50">
              <p className="uppercase text-[7.5px] font-black text-emerald-800">
                {isSecondary ? 'Faturamento' : 'Sinal / Entrada Paga'}
              </p>
              <p className="font-black text-xs text-emerald-800">
                {isSecondary ? 'Faturado na OS 1' : `R$ ${formatCurrencyPrint(displayEntrada)}`}
              </p>
              {!isSecondary && parseCurrencyPrint(displayEntrada) > 0 && resolvedFormaEntrada && (
                <p className="text-[7px] font-black text-emerald-900 mt-0.5 uppercase">
                  Forma da Entrada: {resolvedFormaEntrada}
                </p>
              )}
            </div>
            <div className={`p-1 text-center rounded border ${(!isSecondary && parseCurrencyPrint(displayRestante) > 0) ? 'border-rose-600 bg-rose-50/50' : 'border-slate-400 bg-slate-50'}`}>
              <p className={`uppercase text-[7.5px] font-black ${(!isSecondary && parseCurrencyPrint(displayRestante) > 0) ? 'text-rose-700' : 'text-slate-600'}`}>
                {isSecondary ? 'Saldo Desta OS' : 'Falta / Restante'}
              </p>
              <p className={`font-black text-xs ${(!isSecondary && parseCurrencyPrint(displayRestante) > 0) ? 'text-rose-800' : 'text-slate-900'}`}>
                {isSecondary ? 'R$ 0,00 (Faturamento Único)' : `R$ ${formatCurrencyPrint(displayRestante)}`}
              </p>
              {!isSecondary && parseCurrencyPrint(displayRestante) > 0 && resolvedFormaRestante && (
                <p className="text-[7px] font-black text-rose-900 mt-0.5 uppercase">
                  Forma do Restante: {resolvedFormaRestante}
                </p>
              )}
            </div>
          </div>

          {/* Formas de Pagamento Organizadas e Estruturadas */}
          <div className="bg-slate-50 p-1.5 rounded border border-slate-200 text-[8.5px] space-y-1">
            <div className="flex justify-between items-center flex-wrap gap-1">
              <strong className="text-[7.5px] uppercase text-slate-700 font-black">
                {isSecondary ? 'Vínculo de Cobrança:' : 'Forma(s) de Pagamento Lançadas:'}
              </strong>
              <div className="flex items-center gap-1 flex-wrap">
                {!isSecondary && (displayDescontoNum > 0 || isCortesiaOS) && (
                  <span className="text-[7.5px] font-black text-pink-900 bg-pink-100/90 border border-pink-400 px-2 py-0.5 rounded shadow-xs flex items-center gap-1">
                    <span>
                      {isCortesiaOS
                        ? '🎁 Cortesia (100% Desconto)'
                        : `🏷️ Desconto Produto${displayDescontoPct > 0 ? ` (${displayDescontoPct}%)` : ''}`}
                    </span>
                    <span className="font-bold">
                      (-R$ {formatCurrencyPrint(isCortesiaOS ? (displayDescontoTotalNum || displaySubtotalNum) : displayDescontoNum)})
                    </span>
                  </span>
                )}
                {!isSecondary && activeVoucherCode && (
                  <span className="text-[7.5px] font-black text-emerald-800 bg-emerald-100/90 border border-emerald-400 px-2 py-0.5 rounded shadow-xs flex items-center gap-1">
                    <span>🎟️ Voucher: {activeVoucherCode}</span>
                    {displayDescontoVoucherNum > 0 && (
                      <span className="text-emerald-950 font-bold">
                        (-R$ {formatCurrencyPrint(displayDescontoVoucherNum)})
                      </span>
                    )}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1">
              {isSecondary ? (
                <div className="bg-white border border-indigo-300 rounded px-2 py-0.5 text-indigo-900 font-bold text-[8px] flex items-center gap-1 shadow-xs">
                  <span>🔗 Cobrança Unificada vinculada à Venda / OS Principal (Não duplica débitos no cliente)</span>
                </div>
              ) : isCortesiaOS ? (
                <div className="bg-white border border-pink-400 rounded px-2 py-0.5 text-pink-900 font-black text-[8px] flex items-center gap-1 shadow-xs">
                  <span>🎁 Cortesia (100% de Desconto) — Valor Total: R$ 0,00 | Sem cobrança</span>
                </div>
              ) : isVoucherFullOS ? (
                <div className="bg-white border border-emerald-500 rounded px-2 py-0.5 text-emerald-900 font-black text-[8px] flex items-center gap-1 shadow-xs">
                  <span>🎟️ Quitado 100% por Voucher{activeVoucherCode ? ` (${activeVoucherCode})` : ''} — Valor a Pagar: R$ 0,00</span>
                </div>
              ) : (
                <>
                  {paymentMethodsList.map((methodStr, idx) => (
                    <div key={idx} className="bg-white border border-slate-300 rounded px-2 py-0.5 text-slate-900 font-bold text-[8px] flex items-center gap-1 shadow-xs">
                      <span>{methodStr}</span>
                    </div>
                  ))}
                  {displayTrocoNum > 0 && (
                    <div className="bg-emerald-50 border border-emerald-300 rounded px-2 py-0.5 text-emerald-900 font-black text-[8px] flex items-center gap-1 shadow-xs">
                      <span>Troco: R$ {formatCurrencyPrint(displayTrocoNum)}</span>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Cronograma de Parcelas do Boleto se houver parcelamento */}
            {!isSecondary && (installmentsList.length > 0 || (osSource.boletoTitularTipo || osSource.BOLETO_TITULAR_TIPO)) && (
              <div className="mt-1 pt-1 border-t border-slate-200">
                {(osSource.boletoTitularTipo || osSource.BOLETO_TITULAR_TIPO) && (
                  <div className="mb-1 text-[7.5px] font-bold text-slate-700 bg-indigo-50/70 border border-indigo-200 rounded px-1.5 py-0.5 flex items-center justify-between">
                    <span>Titular / Pagador das Parcelas do Boleto:</span>
                    <span className="font-black text-indigo-950 uppercase">
                      {(osSource.boletoTitularTipo || osSource.BOLETO_TITULAR_TIPO) === 'responsavel'
                        ? `Responsável: ${osSource.boletoPagadorNome || osSource.BOLETO_PAGADOR_NOME || respName || 'Responsável Legal'}${osSource.boletoPagadorCpf || osSource.BOLETO_PAGADOR_CPF || respCpf ? ` (CPF: ${osSource.boletoPagadorCpf || osSource.BOLETO_PAGADOR_CPF || respCpf})` : ''}`
                        : `Cliente: ${osSource.boletoPagadorNome || osSource.BOLETO_PAGADOR_NOME || clientName || 'Cliente Titular'}${osSource.boletoPagadorCpf || osSource.BOLETO_PAGADOR_CPF || clientCpf ? ` (CPF: ${osSource.boletoPagadorCpf || osSource.BOLETO_PAGADOR_CPF || clientCpf})` : ''}`
                      }
                    </span>
                  </div>
                )}
                {installmentsList.length > 0 && (
                  <>
                    <span className="text-[7px] font-black uppercase text-indigo-900 block mb-0.5">
                      📄 Cronograma de Parcelas do Boleto ({installmentsList.length} parcelas):
                    </span>
                    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-1">
                      {installmentsList.map((p, pIdx) => (
                        <div key={pIdx} className="bg-white border border-slate-300 rounded p-0.5 text-center">
                          <span className="block text-[6.5px] font-bold text-slate-500 uppercase">{p.numero || pIdx + 1}ª Parcela</span>
                          <span className="block text-[7.5px] font-black text-slate-900">R$ {formatCurrencyPrint(p.valor)}</span>
                          <span className="block text-[6.5px] font-medium text-slate-600">{formatDatePrint(p.vencimento)}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ─── 5. OBSERVAÇÕES DE MONTAGEM / LABORATÓRIO ──────────────── */}
        {osObservacoes && (
          <div className="mb-1 border border-slate-300 rounded p-1 bg-slate-50/40">
            <h3 className="text-[7.5px] font-black uppercase text-slate-700">Observações de Montagem / Laboratório:</h3>
            <p className="text-[8px] font-medium text-slate-800 leading-tight">{osObservacoes}</p>
          </div>
        )}

        {/* ─── 6. CONTRATO DE VENDA E COMPRA DE ARMAÇÕES DE ÓCULOS, LENTES E LENTES DE CONTATO ───────── */}
        <div className="mb-1.5 text-[8.5px] leading-relaxed text-justify border-2 border-slate-400 p-2.5 rounded-lg bg-slate-50/60 shadow-xs">
          <div className="bg-slate-200/80 border-b border-slate-300 py-1 px-2 rounded mb-1.5 text-center">
            <p className="font-black text-[9.5px] uppercase tracking-wider text-slate-950">
              CONTRATO DE VENDA E COMPRA DE ARMAÇÕES DE ÓCULOS, LENTES E LENTES DE CONTATO
            </p>
          </div>
          
          <div className="space-y-1.5 text-slate-800">
            <p>
              As partes acima nominadas, doravante determinadas ÓTICA e SOLICITANTE{hasDistinctResp ? ` (${clientName}, representado(a) por seu Responsável Legal ${respName}${respCpf ? ` - CPF: ${respCpf}` : ''})` : ''} tem entre si justas e acertadas o presente contrato, pelas cláusulas abaixo:
            </p>
            <p>
              A SOLICITANTE adquire neste ato da OTICA a armação e lente, ou a lente de contato, pelo preço certo e ajustado nas condições acima descritas, cujo valor reconhece a SOLICITANTE como liquido, certo e devido. A compra é feita em carater irrevogável e irretratável obrigando as partes, herdeiros e sucessores.
            </p>
            <p>
              A SOLICITANTE, caso não cumpra com o pagamento dos valores acima descritos, arcará com uma multa de 2% (dois por cento) sobre o valor devido, bem como com o juros de mora e correção monetária dos valores, até a sua quitação. Em caso de não pagamento dos valores acima avançados o nome da SOLICITANTE será inscrito nos serviços de proteção ao crédito SPC e SERASA, o que autoriza de forma expressa.
            </p>
            <p className="font-bold text-slate-900 text-center pt-0.5">
              E por estarem justas e contratadas firmam o presente.
            </p>
          </div>

          {/* Quadro de Resumo Financeiro do Contrato com Destaque */}
          <div className="mt-2 pt-1.5 border-t-2 border-slate-300 grid grid-cols-3 gap-2 text-center bg-white p-1.5 rounded-md border border-slate-200 shadow-2xs">
            <div className="text-[9px] font-black text-slate-950">
              <span className="text-slate-500 font-bold block text-[7.5px] uppercase tracking-wider">Valor do Produto / Venda</span>
              <span>Total: R$ {formatCurrencyPrint(displayTotal)}</span>
            </div>
            <div className="text-[9px] font-black text-emerald-800 border-x border-slate-200">
              <span className="text-emerald-700 font-bold block text-[7.5px] uppercase tracking-wider">Entrada / Sinal</span>
              <span>Entrada: R$ {formatCurrencyPrint(displayEntrada)}</span>
              {!isSecondary && resolvedFormaEntrada && (
                <span className="block text-[7px] font-bold text-emerald-700 uppercase">({resolvedFormaEntrada})</span>
              )}
            </div>
            <div className="text-[9px] font-black text-slate-950">
              <span className="text-slate-500 font-bold block text-[7.5px] uppercase tracking-wider">Saldo Restante</span>
              <span>Restante: R$ {formatCurrencyPrint(displayRestante)}</span>
              {!isSecondary && resolvedFormaRestante && (
                <span className="block text-[7px] font-bold text-rose-700 uppercase">({resolvedFormaRestante})</span>
              )}
            </div>
          </div>
        </div>

        {/* ─── 7. CONFERÊNCIA DE ENTREGA ─────────────────────────────── */}
        <div className="mb-2 flex justify-between items-center text-[8.5px] bg-slate-50 p-1.5 rounded-lg border border-slate-300">
          <div>
            <strong className="text-slate-800">Conferi e recebi os produtos em perfeito estado em:</strong>
            <span className="border-b border-slate-600 px-4 font-black ml-1.5 text-slate-950">____ / ____ / ________</span>
          </div>
          <div>
            <strong className="text-slate-800">Visto do Cliente:</strong>
            <span className="border-b border-slate-600 px-8 ml-1.5 inline-block"></span>
          </div>
        </div>

        {/* ─── 8. ASSINATURAS LADO A LADO ────────────────────────────── */}
        <div className={`pt-1 flex ${hasDistinctResp ? 'justify-between' : 'justify-around'} px-3 text-center`}>
          <div className="w-[30%]">
            <div className="border-t-2 border-slate-900 pt-1 uppercase text-[8.5px] font-black text-slate-900">
              Assinatura do Solicitante
            </div>
            <p className="text-[7.5px] font-bold text-slate-600 truncate mt-0.5">{clientName}</p>
          </div>
          
          {hasDistinctResp && (
            <div className="w-[30%]">
              <div className="border-t-2 border-slate-900 pt-1 uppercase text-[8.5px] font-black text-slate-900">
                Assinatura do Responsável
              </div>
              <p className="text-[7.5px] font-bold text-slate-600 truncate mt-0.5">{respName}</p>
            </div>
          )}

          <div className="w-[30%]">
            <div className="border-t-2 border-slate-900 pt-1 uppercase text-[8.5px] font-black text-slate-900">
              Yasmin Ótica (Visto)
            </div>
            <p className="text-[7.5px] font-bold text-slate-600 mt-0.5">Atendimento / Loja</p>
          </div>
        </div>

        {/* ─── 9. VERSÍCULO DE ENCERRAMENTO (RODAPÉ COMPACTO) ────────── */}
        <div className="mt-1 text-center text-[7px] italic text-slate-500 border-t border-slate-200 pt-0.5">
          "Sonda-me, ó Deus, e conhece o meu coração; prova-me, e conhece os meus pensamentos..." — Salmos 139:23-24
        </div>

      </div>
  );
};

const PrintableOS = ({ osData, clientData }) => {
  if (!osData) return null;
  const safeClient = clientData || osData?.clientData || {};
  const list = (osData.multiOrders && Array.isArray(osData.multiOrders))
    ? osData.multiOrders
    : (osData.orders && Array.isArray(osData.orders))
      ? osData.orders
      : (Array.isArray(osData) ? osData : [osData]);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          @page {
            size: A4 portrait;
            margin: 5mm 7mm !important;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            background: #ffffff !important;
            color: #0f172a !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #print-section {
            display: block !important;
            width: 100% !important;
            max-width: 196mm !important;
            margin: 0 auto !important;
            padding: 0 !important;
          }
          .single-os-sheet-wrapper {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .os-sheet-page {
            page-break-after: always !important;
            break-after: page !important;
            padding-bottom: 2mm;
          }
          .os-sheet-page:last-child {
            page-break-after: avoid !important;
            break-after: avoid !important;
          }
          .os-sheet-page-single {
            page-break-after: avoid !important;
            break-after: avoid !important;
          }
        }
      `}} />

      <div 
        id="print-section" 
        className="hidden print:block bg-white text-slate-900 font-sans text-[9px] leading-tight select-none"
      >
        {list.map((item, idx) => {
          const parentUnit = osData?.unidade || osData?.selectedCity || osData?.CIDADE || osData?.LOJA;
          const mergedItem = {
            ...item,
            unidade: item?.unidade || item?.selectedCity || parentUnit,
            selectedCity: item?.selectedCity || item?.unidade || parentUnit
          };
          return (
            <div key={idx} className={list.length > 1 ? "os-sheet-page" : "os-sheet-page-single"}>
              <SingleOSSheet 
                osData={mergedItem} 
                clientData={item.clientData || safeClient}
                isMulti={list.length > 1}
                index={item.osIndex || (idx + 1)}
                total={item.totalOS || list.length}
              />
            </div>
          );
        })}
      </div>
    </>
  );
};

export default PrintableOS;

