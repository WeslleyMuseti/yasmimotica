import React from 'react';
import {
  resolveDistinctResponsible,
  resolveOSUnit,
  resolveOSFinancials,
  enforceCityOSPrefix
} from '../reparcelamentoUtils';

const isPlaceholderBeneficiary = (val) => /^benefici[aá]rio\s+[oó]culos/i.test(String(val || '').trim());

const formatCurrencyPrint = (val) => {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    return isNaN(val) ? '' : val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  let str = String(val).replace(/R\$\s?/g, '').trim();
  if (!str) return '';
  if (str.includes(',')) {
    str = str.replace(/\./g, '').replace(',', '.');
  }
  const num = parseFloat(str);
  return isNaN(num) ? '' : num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const SingleLabSheet = ({ osData, clientData, isMulti = false, index = 1, total = 1 }) => {
  if (!osData) return null;
  const safeClient = clientData || osData?.clientData || {};
  const osSource = {
    ...(osData?.raw || {}),
    ...(osData || {})
  };

  const dataAtual = new Date().toLocaleDateString('pt-BR');
  const rawSaleDateLab = osSource.dataVenda || osSource['DATA  DA VENDA'] || osSource['DATA DA VENDA'] || osSource['DATA_VENDA'] || osSource['Data da Venda'] || osSource['data_venda'] || osSource['DATA'] || '';
  const dataVendaLab = rawSaleDateLab
    ? (String(rawSaleDateLab).includes('-') && /^\d{4}-\d{2}-\d{2}/.test(String(rawSaleDateLab))
        ? String(rawSaleDateLab).split('T')[0].split('-').reverse().join('/')
        : String(rawSaleDateLab))
    : dataAtual;

  const pickRealName = (...candidates) => {
    for (const c of candidates) {
      const s = String(c || '').trim();
      if (s && !isPlaceholderBeneficiary(s)) return s;
    }
    return '';
  };
  const clientName = pickRealName(
    osSource['TITULAR_NOME'],
    osSource['TITULAR_COMPRA'],
    osSource['COMPRADOR_NOME'],
    osSource['nomeCliente'],
    osSource['CLIENTE'],
    osSource['NOME CLIENTE'],
    osSource.clientName,
    safeClient['TITULAR_NOME'],
    safeClient['Nome Completo'],
    safeClient['NOME'],
    safeClient['CLIENTE']
  );
  const rawPacienteNome = String(
    osSource.pacienteNome || osSource.PACIENTE || osSource.NOME_BENEFICIARIO || osSource.nomePessoa ||
    safeClient.pacienteNome || safeClient.PACIENTE || safeClient.NOME_BENEFICIARIO || safeClient.nomePessoa || ''
  ).trim();
  const pacienteNome = isPlaceholderBeneficiary(rawPacienteNome) ? '' : rawPacienteNome;
  const resolvedLabResp = resolveDistinctResponsible(osSource, safeClient);
  const respName = resolvedLabResp.respName;
  const hasDistinctResp = resolvedLabResp.hasDistinctResp;

  const otica = resolveOSUnit(osSource, safeClient);
  const rawDisplayOS = String(osSource.numeroOS || osSource['OS DA VENDA'] || osSource['OS'] || osSource['VENDA_OS'] || '---').replace(/^#+/, '').trim();
  const displayOS = (rawDisplayOS && rawDisplayOS !== '---')
    ? enforceCityOSPrefix(rawDisplayOS, otica, [], { preserveExistingValidFormat: true, neverResetToSequence: true })
    : '---';

  const rawEntrega = osSource.dataEntrega || osSource.dtEntrega || osSource['PREVISAO_ENTREGA'] || osSource['DATA_ENTREGA'] || osSource['DATA ENTREGA ÓCULOS'] || osSource['Previsão Entrega'] || '';
  const dataEntrega = rawEntrega ? (String(rawEntrega).includes('-') && /^\d{4}-\d{2}-\d{2}/.test(String(rawEntrega)) ? String(rawEntrega).split('T')[0].split('-').reverse().join('/') : String(rawEntrega)) : '';
  const medicoLab = String(osSource.medico || osSource['MEDICO'] || osSource['Médico'] || '').trim();

  const hasOwnProducts = Boolean(osSource.lente || osSource['LENTE'] || osSource.armacao || osSource['ARMAÇÃO'] || osSource['ARMACAO']);
  const lente = String(osSource.lente || osSource['LENTE'] || (!hasOwnProducts ? (safeClient['Lente'] || safeClient['Marca de Lente'] || '') : '')).trim();
  const rawTipoArmacao = String(osSource.armacao || osSource['ARMAÇÃO'] || osSource['ARMACAO'] || (!hasOwnProducts ? (safeClient['Modelo de Armação'] || '') : '')).trim();
  const tipoArmacao = (rawTipoArmacao && lente && rawTipoArmacao.toLowerCase() === lente.toLowerCase()) ? '' : rawTipoArmacao;

  const laboratorio = osSource.laboratorio || osSource['LABORATORIO'] || osSource['Laboratório'] || osSource['LAB'] || safeClient['Laboratório'] || '';
  const tratamento = osSource.tratamento || osSource['TRATAMENTO'] || osSource['Tratamento'] || '';
  const material = osSource.material || osSource['MATERIAL'] || osSource['Material'] || '';
  const cor = osSource.cor || osSource['COR'] || osSource['Cor'] || '';
  const referenciaSku = osSource.referenciaSku || osSource['REFERENCIA_SKU'] || osSource['CODIGO'] || '';
  const observacoes = String(osSource.observacoes || osSource['OBSERVACOES'] || osSource['OBS'] || osSource['Observações'] || '').trim();
  const rawDetalhes = String(osSource.detalhes || osSource['DETALHES'] || '').trim();
  const detalhes = (
    rawDetalhes &&
    !/^venda\s+caixa\s+pdv\s*:/i.test(rawDetalhes) &&
    (!observacoes || rawDetalhes.toLowerCase() !== observacoes.toLowerCase())
  ) ? rawDetalhes : '';

  const isPrimaryLabOS = Number(osSource.osIndex) === 1 || /-\s*1$/.test(rawDisplayOS) || (isMulti && index === 1);
  const resolvedFin = resolveOSFinancials(osSource, safeClient);
  const isCortesiaLab = Boolean(resolvedFin.isCortesia);
  const isVoucherFullLab = Boolean(resolvedFin.isVoucherFullDiscount);
  const isSecondaryLab = !isPrimaryLabOS && Boolean(
    osSource.isSecondaryOS ||
    osSource.financeiroUnificado ||
    (isMulti && index > 1 && (!isCortesiaLab && !isVoucherFullLab && resolvedFin.total === 0))
  );

  const valorTotal = isSecondaryLab ? '0,00 (OS 1)' : (isCortesiaLab ? '0,00 (CORTESIA)' : (isVoucherFullLab ? '0,00 (VOUCHER 100%)' : resolvedFin.totalFmt));
  const valorEntrada = isSecondaryLab ? 'Faturado OS 1' : resolvedFin.entradaFmt;
  const valorRestante = isSecondaryLab ? '0,00' : resolvedFin.restanteFmt;
  const rawFormaLab = osSource.formasPagamento || osSource.formaPagamento || osSource['FORMAS_PAGAMENTO'] || osSource['FORMA_PAGTO'] || osSource['MEIO_PAGAMENTO'] || '';
  const formaPgto = isSecondaryLab
    ? 'Cobrança Unificada na OS 1'
    : isCortesiaLab
    ? '🎁 Cortesia (100% de Desconto)'
    : isVoucherFullLab
    ? '🎟️ Quitado 100% por Voucher'
    : (rawFormaLab ? String(rawFormaLab).replace(/(?:FORMA DE PAGAMENTO|FORMA_PAGTO|FORMA_PAGAMENTO|MEIO_PAGAMENTO)\s*:\s*/gi, '').split(/\n+/).map(s => s.trim()).filter(Boolean).join(' | ') : '');

  // Prescrição (sem vazar grau antigo de safeClient em OS nova e sem copiar Longe para Perto quando não há Perto/Adição)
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
  const hasOnlyFrameLab = Boolean(tipoArmacao && !lente);
  const rawItensLab = Array.isArray(osSource.itens) ? osSource.itens : [];
  const hasOnlyAccessoryLab = rawItensLab.length > 0 && rawItensLab.every(it => {
    const t = String(it?.type || it?.tipo || '').toLowerCase();
    return ['acessorios', 'brindes', 'avulso', 'geral', 'servicos'].includes(t);
  });
  const allowClientRxFallback = !hasOwnRx && !hasOnlyFrameLab && !hasOnlyAccessoryLab;
  const labRx = (camel, upper, altUpper) =>
    osSource[camel] || osSource[upper] || (altUpper ? osSource[altUpper] : '') ||
    (allowClientRxFallback ? (safeClient[upper] || safeClient[camel] || (altUpper ? safeClient[altUpper] : '') || '') : '');

  const odEsf = labRx('odEsf', 'OD_ESF');
  const odCil = labRx('odCil', 'OD_CIL');
  const odEixo = labRx('odEixo', 'OD_EIXO');
  const oeEsf = labRx('oeEsf', 'OE_ESF');
  const oeCil = labRx('oeCil', 'OE_CIL');
  const oeEixo = labRx('oeEixo', 'OE_EIXO');
  const adicao = labRx('adicao', 'ADICAO', 'Adição');
  const odAlt = labRx('odAlt', 'OD_ALT');
  const oeAlt = labRx('oeAlt', 'OE_ALT');
  const odDnp = labRx('odDnp', 'OD_DNP');
  const oeDnp = labRx('oeDnp', 'OE_DNP');
  const odDp = labRx('odDp', 'OD_DP');
  const oeDp = labRx('oeDp', 'OE_DP');
  const odOpa = labRx('odOpa', 'OD_OPA');
  const oeOpa = labRx('oeOpa', 'OE_OPA');
  const odPertoEsf = labRx('odPertoEsf', 'OD_PERTO_ESF');
  const odPertoCilRaw = labRx('odPertoCil', 'OD_PERTO_CIL');
  const odPertoEixoRaw = labRx('odPertoEixo', 'OD_PERTO_EIXO');
  const odPertoDnp = labRx('odPertoDnp', 'OD_PERTO_DNP');
  const odPertoAlt = labRx('odPertoAlt', 'OD_PERTO_ALT');
  const oePertoEsf = labRx('oePertoEsf', 'OE_PERTO_ESF');
  const oePertoCilRaw = labRx('oePertoCil', 'OE_PERTO_CIL');
  const oePertoEixoRaw = labRx('oePertoEixo', 'OE_PERTO_EIXO');
  const oePertoDnp = labRx('oePertoDnp', 'OE_PERTO_DNP');
  const oePertoAlt = labRx('oePertoAlt', 'OE_PERTO_ALT');
  const hasNearOrAdicao = Boolean(adicao || odPertoEsf || oePertoEsf || odPertoCilRaw || oePertoCilRaw);
  const odPertoCil = odPertoCilRaw || (hasNearOrAdicao ? odCil : '');
  const odPertoEixo = odPertoEixoRaw || (hasNearOrAdicao ? odEixo : '');
  const oePertoCil = oePertoCilRaw || (hasNearOrAdicao ? oeCil : '');
  const oePertoEixo = oePertoEixoRaw || (hasNearOrAdicao ? oeEixo : '');

  return (
    <div className="single-lab-sheet-wrapper bg-white text-slate-900 font-sans text-xs leading-tight select-none w-full max-w-[196mm] mx-auto pb-4">
      {/* HEADER COMPACTO */}
      <div className="border-b-2 border-slate-900 pb-3 mb-4 flex justify-between items-center">
        <div className="flex items-center gap-4">
          <img 
            src="/logo-yasmin.png" 
            alt="Yasmin Ótica" 
            className="h-14 max-w-[150px] object-contain" 
            onError={(e) => {
              e.target.onerror = null;
              e.target.src = "/logo-yasmin-transparent.png";
            }}
          />
          <div className="border-l-2 border-slate-900 pl-3">
            <h1 className="text-xl font-black uppercase tracking-wider text-slate-900 leading-none">Laboratório</h1>
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-600 mt-1">Ordem de Serviço Óptica</p>
          </div>
        </div>
        
        <div className="text-right">
          <div className="inline-block bg-slate-950 text-white px-3 py-1 rounded font-black text-sm uppercase tracking-wide">
            OS Nº {displayOS}{isMulti ? ` (${index}/${total})` : ''}
          </div>
            <p className="text-xs font-bold mt-1 text-slate-700">
              Venda: {dataVendaLab} | Emissão: {dataAtual}
            </p>
            {medicoLab && (
              <p className="text-[11px] font-bold text-slate-700 mt-0.5">
                Médico: {medicoLab}
              </p>
            )}
            {dataEntrega && (
              <p className="text-xs font-black text-rose-700 mt-0.5">
                Previsão de Entrega: {dataEntrega}
              </p>
            )}
          </div>
        </div>

        {/* INFO BASIC */}
        <div className="mb-4 grid grid-cols-2 sm:grid-cols-4 gap-3 border border-slate-300 rounded p-3 bg-slate-50/50 text-xs">
          <div>
            <strong className="text-slate-600 block text-[10px] uppercase">Cliente:</strong>
            <span className="font-bold text-slate-900">{clientName || 'Não informado'}</span>
            {hasDistinctResp && (
              <span className="block text-[10px] font-bold text-amber-900 mt-0.5">Resp.: {respName}</span>
            )}
          </div>
          <div><strong className="text-slate-600 block text-[10px] uppercase">Ótica / Loja:</strong> <span className="font-bold text-slate-900">{otica || 'Central'}</span></div>
          <div><strong className="text-slate-600 block text-[10px] uppercase">Lente &amp; Tratamento:</strong> <span className="font-bold text-slate-900 uppercase">{lente || 'Não informada'}{tratamento ? ` (${tratamento})` : ''}{material ? ` [${material}]` : ''}</span></div>
          <div><strong className="text-slate-600 block text-[10px] uppercase">Laboratório:</strong> <span className="font-bold text-slate-900">{laboratorio || 'Não informado'}</span></div>
        </div>
        {pacienteNome && pacienteNome.trim().toLowerCase() !== clientName.trim().toLowerCase() && (
          <div className="mb-3 px-3 py-1.5 bg-amber-50/80 border border-amber-300 rounded text-xs flex items-center justify-between">
            <div>
              <strong className="text-[10px] font-black uppercase text-amber-900 mr-2">Paciente / Beneficiário dos Óculos:</strong>
              <span className="font-black text-slate-900">{pacienteNome}</span>
            </div>
            {dataEntrega && (
              <div className="text-right">
                <span className="text-[10px] font-bold text-slate-600 uppercase mr-1">Prazo de Entrega:</span>
                <span className="font-black text-rose-700">{dataEntrega}</span>
              </div>
            )}
          </div>
        )}
        {detalhes && (
          <div className="mb-3 px-3 py-1.5 bg-amber-50/60 border border-amber-200 rounded text-xs">
            <strong className="text-[10px] font-black uppercase text-amber-900 mr-1.5">Detalhes / Obs do Produto:</strong>
            <span className="font-medium text-slate-800">{detalhes}</span>
          </div>
        )}

        {/* PRESCRIPTION TABLE */}
        <div className="mb-4 border border-slate-300 rounded p-4">
          <div className="flex justify-between items-center border-b border-slate-200 pb-2 mb-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-900">
              Prescrição / Medidas
            </h3>
          </div>
          <table className="w-full text-center border-collapse border border-slate-400 text-xs mb-4">
            <thead>
              <tr className="bg-slate-100 font-black uppercase text-slate-800 text-[10px]">
                <th className="border border-slate-400 py-2 px-2 w-20">Distância</th>
                <th className="border border-slate-400 py-2 px-2 w-12">Olho</th>
                <th className="border border-slate-400 py-2 px-2">Esférico</th>
                <th className="border border-slate-400 py-2 px-2">Cilíndrico</th>
                <th className="border border-slate-400 py-2 px-2">Eixo</th>
              </tr>
            </thead>
            <tbody>
              <tr className="bg-white">
                <td className="border border-slate-400 py-2 px-2 font-black text-left text-slate-900" rowSpan={2}>LONGE</td>
                <td className="border border-slate-400 py-2 px-2 font-black text-slate-900">OD</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{odEsf || '---'}</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{odCil || '---'}</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{odEixo || '---'}</td>
              </tr>
              <tr className="bg-slate-50/70">
                <td className="border border-slate-400 py-2 px-2 font-black text-slate-900">OE</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{oeEsf || '---'}</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{oeCil || '---'}</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{oeEixo || '---'}</td>
              </tr>
              <tr className="bg-white">
                <td className="border border-slate-400 py-2 px-2 font-black text-left text-slate-900" rowSpan={2}>PERTO</td>
                <td className="border border-slate-400 py-2 px-2 font-black text-slate-900">OD</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{odPertoEsf || ''}</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{odPertoCil || ''}</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{odPertoEixo || ''}</td>
              </tr>
              <tr className="bg-slate-50/70">
                <td className="border border-slate-400 py-2 px-2 font-black text-slate-900">OE</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{oePertoEsf || ''}</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{oePertoCil || ''}</td>
                <td className="border border-slate-400 py-2 px-2 font-bold text-slate-900 text-sm">{oePertoEixo || ''}</td>
              </tr>
            </tbody>
          </table>

          {/* AD, DNP, ALTURA DE MONTAGEM, TIPO DE ARMAÇÃO */}
          <table className="w-full text-center border-collapse border border-slate-400 text-xs">
            <tbody>
              <tr>
                <td className="border border-slate-400 py-3 px-3 text-left bg-slate-50 w-24" rowSpan={2}>
                  <div className="font-black text-[10px] text-slate-600 uppercase">AD</div>
                  <div className="text-center font-black text-xl mt-1 text-slate-900">{adicao || '---'}</div>
                </td>
                <td className="border border-slate-400 py-2 px-2 bg-slate-50 text-[10px] font-black uppercase text-slate-600 w-28" rowSpan={2}>
                  Altura de<br/>Montagem
                </td>
                <td className="border border-slate-400 py-2 px-3 font-bold text-slate-900 text-sm">OD: {odAlt || '---'}</td>
                <td className="border border-slate-400 py-2 px-3 text-left bg-slate-50 w-16" rowSpan={2}>
                  <div className="font-black text-[10px] text-slate-600 uppercase">DNP</div>
                </td>
                <td className="border border-slate-400 py-2 px-3 font-bold text-slate-900 text-sm">OD: {odDnp || '---'}</td>
                <td className="border border-slate-400 py-3 px-3 bg-slate-50 text-center w-32" rowSpan={2}>
                  <div className="font-black text-[10px] text-slate-600 uppercase">Tipo de Armação</div>
                  <div className="font-black text-xs mt-1 uppercase text-slate-900">{tipoArmacao || '---'}{cor ? ` (Cor: ${cor})` : ''}{referenciaSku ? ` [Ref: ${referenciaSku}]` : ''}</div>
                </td>
              </tr>
              <tr>
                <td className="border border-slate-400 py-2 px-3 font-bold text-slate-900 bg-slate-50/70 text-sm">OE: {oeAlt || '---'}</td>
                <td className="border border-slate-400 py-2 px-3 font-bold text-slate-900 bg-slate-50/70 text-sm">OE: {oeDnp || '---'}</td>
              </tr>
              {(odDp || oeDp || odOpa || oeOpa || odPertoDnp || oePertoDnp || odPertoAlt || oePertoAlt) && (
                <tr className="bg-slate-50/50 text-xs">
                  <td className="border border-slate-400 py-1.5 px-2 font-bold text-slate-700" colSpan={2}>
                    DP: <span className="text-slate-900">OD {odDp || '---'} / OE {oeDp || '---'}</span>
                  </td>
                  <td className="border border-slate-400 py-1.5 px-2 font-bold text-slate-700" colSpan={2}>
                    OPA: <span className="text-slate-900">OD {odOpa || '---'} / OE {oeOpa || '---'}</span>
                  </td>
                  <td className="border border-slate-400 py-1.5 px-2 font-bold text-slate-700" colSpan={2}>
                    Perto DNP/Alt: <span className="text-slate-900">OD {odPertoDnp || '---'}/{odPertoAlt || '---'} · OE {oePertoDnp || '---'}/{oePertoAlt || '---'}</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex gap-4 mb-4">
          {/* FRAME DATA */}
          <div className="w-1/2 border border-slate-300 rounded p-3 bg-slate-50/30">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-2 mb-3">
              Dados da Armação
            </h3>
            <table className="w-full text-left border-collapse border border-slate-400 text-xs">
              <tbody>
                <tr className="bg-white">
                  <td className="border border-slate-400 py-2.5 px-3 font-bold text-slate-700">Ponte + Aro:</td>
                  <td className="border border-slate-400 py-2.5 px-3 font-black text-center text-slate-900 text-sm">{osSource.ponteAro || osSource.PONTE_ARO || '---'}</td>
                </tr>
                <tr className="bg-slate-50/70">
                  <td className="border border-slate-400 py-2.5 px-3 font-bold text-slate-700">Diagonal Maior:</td>
                  <td className="border border-slate-400 py-2.5 px-3 font-black text-center text-slate-900 text-sm">{osSource.diagonalMaior || osSource.DIAGONAL_MAIOR || '---'}</td>
                </tr>
                <tr className="bg-white">
                  <td className="border border-slate-400 py-2.5 px-3 font-bold text-slate-700">Altura Vertical:</td>
                  <td className="border border-slate-400 py-2.5 px-3 font-black text-center text-slate-900 text-sm">{osSource.alturaVertical || osSource.ALTURA_VERTICAL || '---'}</td>
                </tr>
                <tr className="bg-slate-50/70">
                  <td className="border border-slate-400 py-2.5 px-3 font-bold text-slate-700">Ponte:</td>
                  <td className="border border-slate-400 py-2.5 px-3 font-black text-center text-slate-900 text-sm">{osSource.ponte || osSource.PONTE || '---'}</td>
                </tr>
                <tr className="bg-white">
                  <td className="border border-slate-400 py-2.5 px-3 font-bold text-slate-700">Aro:</td>
                  <td className="border border-slate-400 py-2.5 px-3 font-black text-center text-slate-900 text-sm">{osSource.aro || osSource.ARO || '---'}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* OBSERVATIONS AND ARRIVAL */}
          <div className="w-1/2 border border-slate-300 rounded p-4 bg-slate-50/30 flex flex-col justify-between mb-4">
            <div className="mb-6">
              <div className="text-xs font-black text-slate-600 uppercase mb-3">Data que chegou o óculos</div>
              <div className="text-center font-bold text-base border-b border-slate-400 mx-8 h-6 mb-2"></div>
            </div>
            
            <div className="mt-2">
              <span className="text-xs font-black text-slate-600 uppercase">Obs.:</span>
              {observacoes ? (
                <div className="mt-2 p-2 bg-white border border-slate-300 rounded text-xs font-medium text-slate-900 whitespace-pre-wrap leading-snug min-h-[72px]">
                  {observacoes}
                </div>
              ) : null}
              <div className={`flex flex-col ${observacoes ? 'gap-6 mt-4' : 'gap-8 mt-6'}`}>
                <div className="border-b border-slate-400 w-full"></div>
                <div className="border-b border-slate-400 w-full"></div>
                {!observacoes && <div className="border-b border-slate-400 w-full"></div>}
                {!observacoes && <div className="border-b border-slate-400 w-full"></div>}
              </div>
            </div>
          </div>
        </div>

        {/* BOTTOM FIELDS */}
        <div className="border border-slate-300 rounded p-4 bg-slate-50/50 mt-4">
          <div className="grid grid-cols-3 gap-3 mb-3">
            <div className="flex items-end">
              <span className="text-[10px] font-black uppercase text-slate-700 mr-2 whitespace-nowrap">Valor Total da Venda:</span>
              <span className="border-b border-slate-400 font-black px-2 text-slate-900 flex-1 text-sm h-5 font-mono">
                R$ {valorTotal || '0,00'}
              </span>
            </div>
            <div className="flex items-end">
              <span className="text-[10px] font-black uppercase text-emerald-800 mr-2 whitespace-nowrap">Valor da Entrada:</span>
              <span className="border-b border-slate-400 font-bold px-2 text-emerald-800 flex-1 text-sm h-5 font-mono">
                {isSecondaryLab ? valorEntrada : `R$ ${valorEntrada || '0,00'}`}
              </span>
            </div>
            <div className="flex items-end">
              <span className="text-[10px] font-black uppercase text-rose-800 mr-2 whitespace-nowrap">Saldo Restante:</span>
              <span className="border-b border-slate-400 font-bold px-2 text-rose-800 flex-1 text-sm h-5 font-mono">
                R$ {valorRestante || '0,00'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 mb-3">
            <div className="flex items-end">
              <span className="text-[10px] font-black uppercase text-slate-600 mr-2 whitespace-nowrap">Data da Consulta:</span>
              <div className="border-b border-slate-400 flex-1 h-4"></div>
            </div>
            <div className="flex items-end">
              <span className="text-[10px] font-black uppercase text-slate-600 mr-2 whitespace-nowrap">Forma de Pagamento:</span>
              <span className="border-b border-slate-400 font-bold px-1 text-slate-900 flex-1 uppercase truncate text-xs h-4">{formaPgto || '---'}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex items-end">
              <span className="text-[10px] font-black uppercase text-slate-600 mr-2 whitespace-nowrap">Resp. pela Entrega:</span>
              <div className="border-b border-slate-400 flex-1 h-4"></div>
            </div>
            <div className="flex items-end">
              <span className="text-[10px] font-black uppercase text-slate-600 mr-2 whitespace-nowrap">Resp. pela Retirada:</span>
              <div className="border-b border-slate-400 flex-1 h-4"></div>
            </div>
          </div>
        </div>
        
      </div>
  );
};

const PrintableLabOS = ({ osData, clientData }) => {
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
            margin: 8mm 10mm !important;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            background: #ffffff !important;
            color: #000 !important;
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
          .lab-sheet-page {
            page-break-after: always !important;
            break-after: page !important;
            padding-bottom: 4mm;
          }
          .lab-sheet-page:last-child {
            page-break-after: avoid !important;
            break-after: avoid !important;
          }
          .hide-on-lab-print {
            display: none !important;
          }
        }
      `}} />

      <div id="print-section" className="hidden print:block bg-white text-slate-900 font-sans text-xs leading-tight select-none w-full max-w-[196mm] mx-auto pb-4">
        {list.map((item, idx) => {
          const parentUnit = osData?.unidade || osData?.selectedCity || osData?.CIDADE || osData?.LOJA;
          const mergedItem = {
            ...item,
            unidade: item?.unidade || item?.selectedCity || parentUnit,
            selectedCity: item?.selectedCity || item?.unidade || parentUnit
          };
          return (
            <div key={idx} className={list.length > 1 ? "lab-sheet-page" : ""}>
              <SingleLabSheet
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

export default PrintableLabOS;

