import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
  X, Save, FileEdit, PlusCircle, Package, DollarSign, Tag, 
  Layers, Calendar, Building2, User, Eye, Glasses, CheckCircle2,
  AlertTriangle, Upload, Trash2, Shield, Info, FileText
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { CANONICAL_ALIASES } from './DataTable';

const RowEditModal = ({ 
  isOpen, 
  onClose, 
  onSave, 
  rowData, 
  allCols = [], 
  COLUMN_LABELS = {}, 
  sheetName = '', 
  mode = 'edit' 
}) => {
  const [formData, setFormData] = useState({});
  // 🛡️ Guarda de sessão aberta: evita que atualizações em segundo plano do Firestore apaguem a edição da linha
  const initializedRowKeyRef = useRef(null);
  // 🛡️ Preserva campos estruturados (arrays, objetos e booleanos) para nunca corromper itens/parcelas/payments/isCortesia ao salvar
  const preservedStructuredFieldsRef = useRef({});

  const isDateFieldKey = (k) => {
    const kl = String(k || '').toLowerCase();
    return kl.includes('data') || kl.includes('venc') || kl.includes('nasc') || kl.includes('validade') || kl.includes('recebimento') || kl.includes('pagamento');
  };

  const toDateInputIso = (val) => {
    if (!val) return '';
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (br) return `${br[3]}-${br[2]}-${br[1]}`;
    return '';
  };

  useEffect(() => {
    if (!isOpen || !rowData) {
      initializedRowKeyRef.current = null;
      return;
    }
    const rowKey = `${sheetName}|${mode}|${rowData.id || rowData._id || rowData.REFERENCIA_SKU || rowData.OS || rowData['OS DA VENDA'] || 'new'}`;
    if (initializedRowKeyRef.current === rowKey) return;
    initializedRowKeyRef.current = rowKey;
    if (rowData) {
      const initialData = {};
      const preserved = {};
      Object.keys(rowData).forEach(key => {
        let val = rowData[key];
        // Preserva arrays, objetos simples e booleanos sem corromper em "[object Object]" ou "false"
        if (Array.isArray(val) || (val && typeof val === 'object' && !(val instanceof Date))) {
          preserved[key] = val;
          return;
        }
        if (typeof val === 'boolean') {
          preserved[key] = val;
          return;
        }
        if (val instanceof Date) {
          val = val.toISOString().split('T')[0];
        } else if (typeof val === 'number' && val > 30000 && val < 60000 && isDateFieldKey(key)) {
          const d = new Date((val - 25569) * 86400 * 1000);
          val = d.toISOString().split('T')[0];
        }
        initialData[key] = val !== undefined && val !== null ? String(val) : '';
      });
      preservedStructuredFieldsRef.current = preserved;

      // Sincroniza valores entre aliases do mesmo grupo para não deixar campos canônicos vazios
      CANONICAL_ALIASES.forEach(group => {
        let foundVal = null;
        for (const k of group.keys) {
          const v = initialData[k];
          if (v !== undefined && v !== null && String(v).trim() !== '') {
            foundVal = v;
            break;
          }
        }
        if (foundVal !== null) {
          group.keys.forEach(k => {
            if (initialData[k] !== undefined && (!initialData[k] || String(initialData[k]).trim() === '')) {
              initialData[k] = foundVal;
            }
          });
        }
      });

      if (sheetName === 'CAD_LENTES') {
        const rawTipo = String(initialData['TIPO_LENTE'] || initialData['tipo_lente'] || initialData['FORMATO'] || initialData['formato'] || '').trim().toLowerCase();
        let defaultTipo = '';
        if (rawTipo.includes('físic') || rawTipo.includes('fisic')) {
          defaultTipo = 'Física';
        } else if (rawTipo.includes('digit')) {
          defaultTipo = 'Digital';
        } else {
          const rawSt = initialData['ESTOQUE'] !== undefined ? initialData['ESTOQUE'] : initialData['estoque'];
          const isInf = rawSt === 'infinito' || rawSt === 'Infinito' || rawSt === 999999 || rawSt === '999999' || rawSt === '♾️' || String(rawSt || '').toLowerCase().includes('infinito') || rawSt === undefined || rawSt === '';
          defaultTipo = isInf ? 'Digital' : 'Física';
        }
        initialData['TIPO_LENTE'] = defaultTipo;
        initialData['FORMATO'] = defaultTipo;
      }

      setFormData(initialData);
    }
  }, [isOpen, rowData, sheetName, mode]);

  const handleChange = (col, value) => {
    setFormData(prev => {
      const updated = { ...prev, [col]: value };
      const colTrimmed = String(col || '').trim().toLowerCase();
      const group = CANONICAL_ALIASES.find(g =>
        g.keys.some(k => k.toLowerCase() === colTrimmed)
      );
      if (group) {
        group.keys.forEach(aliasKey => {
          if (prev[aliasKey] !== undefined || rowData?.[aliasKey] !== undefined) {
            updated[aliasKey] = value;
          }
        });
      }
      return updated;
    });
  };

  const handleFieldChange = handleChange;

  const handleSave = () => {
    const cleanData = {};
    // Restaura primeiro arrays, objetos e booleanos preservados da linha original
    Object.keys(preservedStructuredFieldsRef.current || {}).forEach(k => {
      if (!k.startsWith('_')) {
        cleanData[k] = preservedStructuredFieldsRef.current[k];
      }
    });
    Object.keys(formData).forEach(k => {
      if (!k.startsWith('_')) {
        cleanData[k] = formData[k];
      }
    });
    // Preserva booleanos que possam ter sido alterados explicitamente (ex: contarNoCaixa)
    if (formData.CONTAR_NO_CAIXA === 'Não') {
      cleanData.contarNoCaixa = false;
    } else if (formData.CONTAR_NO_CAIXA === 'Sim') {
      cleanData.contarNoCaixa = true;
    }
    onSave(cleanData);
  };

  // Identificar o contexto do formulário para exibir ícone e título temático
  const entityType = useMemo(() => {
    // 1. Prioridade estrita pelo nome da tabela/planilha
    if (sheetName) {
      if (sheetName === 'CONTAS_RECEBER') {
        return { label: 'Conta a Receber (Mensalidade / Boleto)', icon: <DollarSign className="text-emerald-400" size={24} />, color: 'from-emerald-500/20 to-teal-500/20', border: 'border-emerald-500/30' };
      }
      if (sheetName === 'CONTAS_PAGAR') {
        return { label: 'Conta a Pagar (Despesa)', icon: <DollarSign className="text-rose-400" size={24} />, color: 'from-rose-500/20 to-red-500/20', border: 'border-rose-500/30' };
      }
      if (sheetName === 'CLIENTES_CADASTRADOS') {
        return { label: 'Cadastro de Cliente', icon: <User className="text-indigo-400" size={24} />, color: 'from-indigo-500/20 to-purple-500/20', border: 'border-indigo-500/30' };
      }
      if (sheetName === 'CAD_ARMACOES') {
        return { label: 'Armação em Estoque', icon: <Glasses className="text-fuchsia-400" size={24} />, color: 'from-fuchsia-500/20 to-pink-500/20', border: 'border-fuchsia-500/30' };
      }
      if (sheetName === 'CAD_LENTES') {
        return { label: 'Lente Oftálmica', icon: <Eye className="text-sky-400" size={24} />, color: 'from-sky-500/20 to-blue-500/20', border: 'border-sky-500/30' };
      }
      if (sheetName === 'Registro_Vendas' || sheetName === 'BD MARKETING') {
        return { label: 'Registro de Venda / OS', icon: <FileText className="text-amber-400" size={24} />, color: 'from-amber-500/20 to-orange-500/20', border: 'border-amber-500/30' };
      }
      if (sheetName === 'VOUCHERS') {
        return { label: 'Voucher / Cupom Promocional', icon: <Tag className="text-violet-400" size={24} />, color: 'from-violet-500/20 to-purple-500/20', border: 'border-violet-500/30' };
      }
      if (sheetName === 'TRANSFERENCIAS_ESTOQUE') {
        return { label: 'Transferência de Estoque', icon: <Package className="text-emerald-400" size={24} />, color: 'from-emerald-500/20 to-teal-500/20', border: 'border-emerald-500/30' };
      }
    }

    // 2. Heurística inteligente baseada nas colunas do registro
    const colsStr = allCols.join(' ').toLowerCase();
    if (colsStr.includes('tamanho') || colsStr.includes('armacao') || colsStr.includes('armação') || colsStr.includes('sku')) {
      return { label: 'Armação em Estoque', icon: <Glasses className="text-fuchsia-400" size={24} />, color: 'from-fuchsia-500/20 to-pink-500/20', border: 'border-fuchsia-500/30' };
    }
    if (colsStr.includes('indice') || colsStr.includes('esferico') || colsStr.includes('lente')) {
      return { label: 'Lente Oftálmica', icon: <Eye className="text-sky-400" size={24} />, color: 'from-sky-500/20 to-blue-500/20', border: 'border-sky-500/30' };
    }
    if (colsStr.includes('fornecedor') || colsStr.includes('despesa') || colsStr.includes('pagar')) {
      return { label: 'Conta a Pagar (Despesa)', icon: <DollarSign className="text-rose-400" size={24} />, color: 'from-rose-500/20 to-red-500/20', border: 'border-rose-500/30' };
    }
    // Verificações financeiras antes de CPF genérico (evita confundir Contas a Receber com Cadastro de Cliente)
    if (colsStr.includes('receber') || colsStr.includes('venda_os') || colsStr.includes('documento') || colsStr.includes('meio_pagamento') || (colsStr.includes('vencimento') && colsStr.includes('valor'))) {
      return { label: 'Conta a Receber (Receita / Boleto)', icon: <DollarSign className="text-emerald-400" size={24} />, color: 'from-emerald-500/20 to-teal-500/20', border: 'border-emerald-500/30' };
    }
    if (colsStr.includes('whatsapp') || colsStr.includes('nascimento') || (colsStr.includes('cpf') && !colsStr.includes('vencimento'))) {
      return { label: 'Cadastro de Cliente', icon: <User className="text-indigo-400" size={24} />, color: 'from-indigo-500/20 to-purple-500/20', border: 'border-indigo-500/30' };
    }
    return { label: 'Registro do ERP', icon: <Package className="text-sky-400" size={24} />, color: 'from-sky-500/20 to-indigo-500/20', border: 'border-sky-500/30' };
  }, [allCols, sheetName]);

  // Desduplicação Inteligente de Colunas (Elimina campos duplicados como STATUS e status, CLIENTE e NOME CLIENTE)
  const deduplicatedCols = useMemo(() => {
    const seenGroups = new Set();
    const result = [];

    allCols.forEach(col => {
      if (!col || col.startsWith('_')) return;
      const colTrimmed = String(col).trim();
      const group = CANONICAL_ALIASES.find(g =>
        g.keys.some(k => k.toLowerCase() === colTrimmed.toLowerCase())
      );

      if (group) {
        if (!seenGroups.has(group.id)) {
          seenGroups.add(group.id);
          result.push(col);
        }
      } else {
        const lower = colTrimmed.toLowerCase();
        if (!seenGroups.has(lower)) {
          seenGroups.add(lower);
          result.push(col);
        }
      }
    });

    return result;
  }, [allCols]);

  // Agrupamento Inteligente de Campos Desduplicados
  const groupedFields = useMemo(() => {
    const mainCols = [];
    const financeCols = [];
    const techCols = [];
    const dateLocCols = [];
    const notesCols = [];
    const otherCols = [];

    const classified = new Set();

    deduplicatedCols.forEach(col => {
      if (!col || col.startsWith('_')) return;
      const k = col.toLowerCase().trim();

      // 1. Financeiro / Preços / Estoque / Status
      if (k.includes('preco') || k.includes('preço') || k.includes('valor') || k.includes('custo') || k.includes('estoque') || k.includes('status') || k.includes('devido')) {
        financeCols.push(col);
        classified.add(col);
      }
      // 2. Identificação Principal
      else if (k.includes('marca') || k.includes('modelo') || k.includes('tipo_lente') || k.includes('formato') || k.includes('descricao') || k.includes('descrição') || k.includes('nome') || k.includes('cliente') || k.includes('fornecedor') || k.includes('sku') || k.includes('referencia') || k.includes('referência') || k === 'os' || k.includes('nº da os') || k.includes('venda_os')) {
        mainCols.push(col);
        classified.add(col);
      }
      // 3. Especificações Técnicas / Atributos
      else if (k.includes('cor') || k.includes('tamanho') || k.includes('material') || k.includes('tratamento') || k.includes('indice') || k.includes('índice') || k.includes('esferico') || k.includes('esférico') || k.includes('cilindrico') || k.includes('cilíndrico') || k.includes('adicao') || k.includes('adição') || k.includes('imagem') || k.includes('foto')) {
        techCols.push(col);
        classified.add(col);
      }
      // 4. Datas / Localização
      else if (k.includes('data') || k.includes('vencimento') || k.includes('pagamento') || k.includes('recebimento') || k.includes('cidade') || k.includes('loja') || k.includes('unidade') || k.includes('cep') || k.includes('rua') || k.includes('bairro') || k.includes('estado')) {
        dateLocCols.push(col);
        classified.add(col);
      }
      // 5. Observações
      else if (k.includes('obs') || k.includes('observacoes') || k.includes('observações') || k.includes('detalhes') || k.includes('motivo')) {
        notesCols.push(col);
        classified.add(col);
      }
      // 6. Demais
      else {
        otherCols.push(col);
        classified.add(col);
      }
    });

    return { mainCols, financeCols, techCols, dateLocCols, notesCols, otherCols };
  }, [deduplicatedCols]);

  const getFieldLabel = (col) => {
    if (COLUMN_LABELS[col]) return COLUMN_LABELS[col];
    const colTrimmed = String(col || '').trim().toLowerCase();
    const group = CANONICAL_ALIASES.find(g =>
      g.keys.some(k => k.toLowerCase() === colTrimmed)
    );
    if (group && group.label) return group.label;
    return col.replace(/_/g, ' ');
  };

  const renderFieldInput = (col) => {
    const k = col.toLowerCase().trim();
    const label = COLUMN_LABELS[col] || col;
    const value = formData[col] || '';

    // Lentes oftálmicas: suporte a Tipo de Lente (Física vs Digital)
    if (sheetName === 'CAD_LENTES' && (k === 'tipo_lente' || k === 'formato' || k === 'tipo da lente' || k === 'tipo')) {
      const rawVal = value || formData['TIPO_LENTE'] || formData['FORMATO'] || '';
      const rawLower = String(rawVal).trim().toLowerCase();
      const rawStock = formData['ESTOQUE'] !== undefined ? formData['ESTOQUE'] : formData['estoque'];
      const isInfiniteStock = rawStock === 'infinito' || rawStock === 'Infinito' || rawStock === 999999 || rawStock === '999999' || rawStock === '♾️' || String(rawStock || '').toLowerCase().includes('infinito') || rawStock === undefined || rawStock === '';
      const isFisica = rawLower.includes('físic') || rawLower.includes('fisic');
      return (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Classificação</span>
            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${isFisica ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' : 'bg-sky-500/20 text-sky-300 border border-sky-500/30'}`}>
              {isFisica ? '👓 Lente Física' : '🔬 Lente Digital'}
            </span>
          </div>
          <div className="flex items-center gap-2 mb-1.5">
            <button
              type="button"
              onClick={() => {
                handleFieldChange(col, 'Física');
                handleFieldChange('TIPO_LENTE', 'Física');
                handleFieldChange('FORMATO', 'Física');
                if (isInfiniteStock) {
                  handleFieldChange('ESTOQUE', '10');
                }
              }}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-black border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                isFisica
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200 shadow-sm'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <span>👓</span> Lente Física
            </button>
            <button
              type="button"
              onClick={() => {
                handleFieldChange(col, 'Digital');
                handleFieldChange('TIPO_LENTE', 'Digital');
                handleFieldChange('FORMATO', 'Digital');
                handleFieldChange('ESTOQUE', '999999');
              }}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-black border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                !isFisica
                  ? 'bg-sky-500/20 border-sky-400 text-sky-200 shadow-sm'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <span>🔬</span> Lente Digital
            </button>
          </div>
          <p className="text-[10px] text-slate-400">
            {isFisica ? 'Lente física de estoque pronto na loja (controle de unidades).' : 'Lente sob medida (surfaçagem digital em laboratório - estoque infinito).'}
          </p>
        </div>
      );
    }

    // Lentes oftálmicas: suporte híbrido (Estoque Infinito OU Quantidade Física específica)
    if (sheetName === 'CAD_LENTES' && (k === 'estoque' || k === 'em estoque' || k === 'qtd')) {
      const rawTipo = formData['TIPO_LENTE'] || formData['FORMATO'] || formData['tipo_lente'] || formData['formato'] || '';
      const isFisica = String(rawTipo).trim().toLowerCase().includes('físic') || String(rawTipo).trim().toLowerCase().includes('fisic');
      const isValInfinite = !isFisica || value === 999999 || value === '999999' || String(value || '').toLowerCase().includes('infinito') || value === '' || value === undefined;
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-2 mb-1.5">
            <button
              type="button"
              onClick={() => {
                handleFieldChange(col, '999999');
                handleFieldChange('TIPO_LENTE', 'Digital');
                handleFieldChange('FORMATO', 'Digital');
              }}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-black border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                isValInfinite
                  ? 'bg-sky-500/20 border-sky-400 text-sky-200 shadow-sm'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <span>♾️</span> Estoque Infinito
            </button>
            <button
              type="button"
              onClick={() => {
                handleFieldChange(col, isValInfinite ? '10' : (value || '0'));
                handleFieldChange('TIPO_LENTE', 'Física');
                handleFieldChange('FORMATO', 'Física');
              }}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-black border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                !isValInfinite
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-sm'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <span>🔢</span> Quantidade Física
            </button>
          </div>
          {isValInfinite ? (
            <div className="flex items-center gap-2.5 p-3.5 bg-sky-500/10 border border-sky-500/30 rounded-xl text-xs text-sky-300">
              <span className="text-xl">♾️</span>
              <div>
                <p className="font-black text-white">Estoque Infinito (Sob Demanda)</p>
                <p className="text-[10px] text-slate-400">Lentes oftálmicas produzidas sob medida pelo laboratório, sem controle de saldo finito.</p>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <input
                type="number"
                min="0"
                value={value === '999999' ? '' : value}
                onChange={(e) => handleFieldChange(col, e.target.value)}
                placeholder="Ex: 10 (pares em estoque)"
                className="w-full bg-slate-800 border border-emerald-500/40 rounded-xl px-4 py-2.5 text-white font-bold text-sm focus:outline-none focus:border-emerald-400"
              />
              <p className="text-[10px] text-slate-400">Quantidade física real de lentes em estoque nesta loja.</p>
            </div>
          )}
        </div>
      );
    }

    // Imagem / Foto / Comprovante
    if (k.includes('imagem') || k.includes('foto') || k.includes('comprovante')) {
      const isPdf = typeof value === 'string' && value.startsWith('data:application/pdf');
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-bold border border-slate-700 cursor-pointer transition-all">
              <Upload size={14} className="text-sky-400" />
              <span>{value ? 'Trocar Arquivo / Comprovante' : 'Selecionar Comprovante (Foto/PDF)'}</span>
              <input
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files[0];
                  if (!file) return;
                  if (file.size > 4 * 1024 * 1024) {
                    const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
                    alert(`O arquivo selecionado possui ${sizeMB}MB. O limite máximo permitido é de 4MB para manter o sistema leve e rápido.`);
                    return;
                  }
                  if (file.type === 'application/pdf') {
                    const reader = new FileReader();
                    reader.onload = () => handleChange(col, reader.result);
                    reader.readAsDataURL(file);
                    return;
                  }
                  const reader = new FileReader();
                  reader.onload = (event) => {
                    const img = new Image();
                    img.onload = () => {
                      const canvas = document.createElement('canvas');
                      let { width, height } = img;
                      const maxDim = 1200;
                      if (width > height) {
                        if (width > maxDim) { height *= maxDim / width; width = maxDim; }
                      } else {
                        if (height > maxDim) { width *= maxDim / height; height = maxDim; }
                      }
                      canvas.width = width; canvas.height = height;
                      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                      handleChange(col, canvas.toDataURL('image/webp', 0.8));
                    };
                    img.src = event.target.result;
                  };
                  reader.readAsDataURL(file);
                }}
              />
            </label>
            {value && (
              <button
                type="button"
                onClick={() => handleChange(col, '')}
                className="p-2 text-rose-400 hover:bg-rose-500/20 rounded-xl transition-all"
                title="Remover anexo"
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
          {value && (
            isPdf ? (
              <div className="p-3 bg-slate-950 border border-white/10 rounded-xl flex items-center gap-2 text-xs text-sky-400">
                <FileText size={18} />
                <span>Documento PDF Anexado</span>
              </div>
            ) : (
              <div className="w-28 h-28 rounded-2xl bg-black/40 border border-white/20 overflow-hidden shadow-inner flex items-center justify-center p-1">
                <img src={value} alt="Preview" className="w-full h-full object-contain rounded-xl" />
              </div>
            )
          )}
        </div>
      );
    }

    // Status de Pagamento / Registro (contexto por coleção)
    if (k.includes('status')) {
      const currentStatus = String(value || (sheetName === 'VOUCHERS' ? 'Ativo' : 'Pendente')).trim();
      const options =
        sheetName === 'VOUCHERS'
          ? ['Ativo', 'Inativo', 'Esgotado']
          : sheetName === 'CONTAS_PAGAR'
          ? ['Pendente', 'Pago', 'Atrasado', 'Cancelado']
          : sheetName === 'CONTAS_RECEBER'
          ? ['Pendente', 'Recebido', 'Atrasado', 'Cancelado']
          : sheetName === 'CLIENTES_CADASTRADOS'
          ? ['Em dia', 'Pendente', 'Inadimplente']
          : ['Em dia', 'Pago', 'Recebido', 'Pendente', 'Atrasado', 'Inadimplente'];

      return (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-1.5">
            {options.map(opt => {
              const isSelected = currentStatus.toLowerCase() === opt.toLowerCase();
              let btnStyle = 'bg-slate-900/60 text-slate-400 border-slate-800 hover:border-slate-700';
              if (isSelected) {
                if (['em dia', 'pago', 'recebido', 'ativo'].includes(opt.toLowerCase())) {
                  btnStyle = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50 shadow-sm';
                } else if (['pendente'].includes(opt.toLowerCase())) {
                  btnStyle = 'bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-sm';
                } else {
                  btnStyle = 'bg-rose-500/20 text-rose-300 border-rose-500/50 shadow-sm';
                }
              }

              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleChange(col, opt)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase border transition-all ${btnStyle}`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
          <input
            type="text"
            value={value}
            onChange={(e) => handleChange(col, e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-sky-500"
            placeholder="Outro status personalizado..."
          />

          {sheetName === 'CONTAS_RECEBER' && ['pago', 'recebido', 'em dia'].includes(currentStatus.toLowerCase()) && (
            <div className="mt-2 p-2.5 bg-slate-950/80 border border-slate-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-300 block">
                  Contabilizar no Fluxo de Caixa?
                </span>
                <span className="text-[9px] text-slate-500 font-medium block">
                  {formData.CONTAR_NO_CAIXA === 'Não'
                    ? '⚠️ Apenas baixa no título (não gera movimentação no caixa).'
                    : '✅ O valor será lançado como entrada no Fluxo de Caixa.'}
                </span>
              </div>
              <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => {
                    handleChange('CONTAR_NO_CAIXA', 'Sim');
                    handleChange('contarNoCaixa', true);
                  }}
                  className={`px-2.5 py-1 text-[10px] font-black rounded-md transition-all ${
                    formData.CONTAR_NO_CAIXA !== 'Não'
                      ? 'bg-emerald-500 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Sim
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleChange('CONTAR_NO_CAIXA', 'Não');
                    handleChange('contarNoCaixa', false);
                  }}
                  className={`px-2.5 py-1 text-[10px] font-black rounded-md transition-all ${
                    formData.CONTAR_NO_CAIXA === 'Não'
                      ? 'bg-amber-500 text-slate-950 shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Não
                </button>
              </div>
            </div>
          )}
        </div>
      );
    }

    // Unidade / Cidade / Loja
    if (k === 'unidade' || k === 'cidade' || k === 'loja') {
      const baseOptions = sheetName === 'VOUCHERS'
        ? [
            { value: 'Todas', label: 'Todas as Lojas' },
            { value: 'Cajati', label: 'Cajati (CAJ)' },
            { value: 'Registro', label: 'Registro (REG)' },
            { value: 'Jacupiranga', label: 'Jacupiranga (JAC)' },
            { value: 'Venda Externa', label: 'Venda Externa (EXT)' },
            { value: 'Central', label: 'Central' }
          ]
        : [
            { value: 'Central', label: 'Central (Todas as Lojas)' },
            { value: 'Cajati', label: 'Cajati (CAJ)' },
            { value: 'Registro', label: 'Registro (REG)' },
            { value: 'Jacupiranga', label: 'Jacupiranga (JAC)' },
            { value: 'Venda Externa', label: 'Venda Externa (EXT)' },
            { value: 'Eldorado', label: 'Eldorado' },
            { value: 'Pariquera-Açu', label: 'Pariquera-Açu' },
            { value: 'Barra do Turvo', label: 'Barra do Turvo' },
            { value: 'Iguape', label: 'Iguape' },
            { value: 'Cananéia', label: 'Cananéia' },
            { value: 'Sete Barras', label: 'Sete Barras' },
            { value: 'Ilha Comprida', label: 'Ilha Comprida' },
            { value: 'Juquiá', label: 'Juquiá' },
            { value: 'Miracatu', label: 'Miracatu' },
            { value: 'Itariri', label: 'Itariri' },
            { value: 'Pedro de Toledo', label: 'Pedro de Toledo' }
          ];
      const currentVal = String(value || '').trim();
      const hasCurrentInOptions = !currentVal || baseOptions.some(opt => opt.value.toLowerCase() === currentVal.toLowerCase());
      return (
        <select
          value={currentVal}
          onChange={(e) => handleChange(col, e.target.value)}
          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-bold focus:outline-none focus:border-sky-500 transition-all cursor-pointer"
        >
          <option value="" className="bg-slate-900 text-slate-400">— Selecione —</option>
          {!hasCurrentInOptions && (
            <option value={currentVal} className="bg-slate-900 text-white">{currentVal}</option>
          )}
          {baseOptions.map(opt => (
            <option key={opt.value} value={opt.value} className="bg-slate-900 text-white">{opt.label}</option>
          ))}
        </select>
      );
    }

    // Material (Ótica)
    if (k === 'material') {
      return (
        <div className="space-y-1">
          <input
            type="text"
            list="material-options"
            value={value}
            onChange={(e) => handleChange(col, e.target.value)}
            placeholder="Ex: Acetato, Metal, Resina, Policarbonato..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 transition-all"
          />
          <datalist id="material-options">
            <option value="Acetato" />
            <option value="Metal" />
            <option value="Titânio" />
            <option value="Resina" />
            <option value="Policarbonato" />
            <option value="Trivex" />
            <option value="Cristal" />
          </datalist>
        </div>
      );
    }

    // Tratamento de Lente
    if (k.includes('tratamento')) {
      return (
        <div className="space-y-1">
          <input
            type="text"
            list="tratamento-options"
            value={value}
            onChange={(e) => handleChange(col, e.target.value)}
            placeholder="Ex: Anti-reflexo, Blue UV, Fotossensível..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 transition-all"
          />
          <datalist id="tratamento-options">
            <option value="Anti-reflexo" />
            <option value="Blue UV (Filtro Azul)" />
            <option value="Fotossensível (Transitions)" />
            <option value="Anti-risco" />
            <option value="Hidrorrepelente" />
          </datalist>
        </div>
      );
    }

    // Datas estruturadas (Vencimento, Pagamento, Recebimento, Validade) -> ISO YYYY-MM-DD para comparação segura
    if (
      k === 'data_vencimento' || k === 'data vencimento' || k === 'vencimento' || k === 'data de vencimento' ||
      k === 'data_recebimento' || k === 'data recebimento' || k === 'data_pagamento' || k === 'data pagamento' ||
      k === 'validade'
    ) {
      const isoVal = toDateInputIso(value);
      return (
        <input
          type="date"
          value={isoVal}
          onChange={(e) => handleChange(col, e.target.value)}
          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono font-bold focus:outline-none focus:border-sky-500 transition-all"
        />
      );
    }

    // Preços / Valores
    if (k.includes('preco') || k.includes('preço') || k.includes('valor') || k.includes('custo') || k.includes('devido')) {
      const isVoucherPercent =
        sheetName === 'VOUCHERS' &&
        k.includes('desconto') &&
        String(formData.TIPO_DESCONTO || formData.tipo_desconto || '').toUpperCase().includes('PORCENT');
      return (
        <div className="relative">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-black text-emerald-400">
            {isVoucherPercent ? '%' : 'R$'}
          </span>
          <input
            type="text"
            value={value}
            onChange={(e) => handleChange(col, e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-white font-mono font-bold placeholder-slate-600 focus:outline-none focus:border-emerald-500 transition-all"
            placeholder={isVoucherPercent ? '10' : '0,00'}
          />
        </div>
      );
    }

    // Estoque
    if (k === 'estoque' || k.includes('qtd')) {
      const num = parseInt(value, 10) || 0;
      return (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleChange(col, Math.max(0, num - 1))}
            className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-black text-sm flex items-center justify-center border border-slate-700 transition-all"
          >
            -
          </button>
          <input
            type="number"
            value={value}
            onChange={(e) => handleChange(col, e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-center text-xs text-white font-mono font-bold focus:outline-none focus:border-sky-500"
            placeholder="0"
          />
          <button
            type="button"
            onClick={() => handleChange(col, num + 1)}
            className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-black text-sm flex items-center justify-center border border-slate-700 transition-all"
          >
            +
          </button>
        </div>
      );
    }

    // Observações / Texto longo
    if (k.includes('obs') || k.includes('observacoes') || k.includes('observações') || k.includes('detalhes')) {
      return (
        <textarea
          rows={2}
          value={value}
          onChange={(e) => handleChange(col, e.target.value)}
          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 transition-all resize-none"
          placeholder="Digite observações importantes sobre este registro..."
        />
      );
    }

    // Input Padrão
    return (
      <input
        type="text"
        value={value}
        onChange={(e) => handleChange(col, e.target.value)}
        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 transition-all"
        placeholder="Não informado..."
      />
    );
  };

  const modalContent = (
    <AnimatePresence>
      {isOpen && rowData && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-slate-950/85 backdrop-blur-md overflow-y-auto"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 15 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 15 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-5xl max-h-[92vh] flex flex-col bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden my-auto"
          >
            {/* Header com estilo elegante */}
            <div className="p-5 sm:p-7 border-b border-slate-800 bg-slate-950/70 flex justify-between items-center shrink-0">
              <div className="flex items-center gap-4">
                <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${entityType.color} flex items-center justify-center border ${entityType.border} shadow-lg shadow-black/40 shrink-0`}>
                  {entityType.icon}
                </div>
                <div>
                  <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
                    {mode === 'add' ? 'Novo Registro no Catálogo' : `Editar ${entityType.label}`}
                  </h2>
                  <p className="text-xs text-slate-400 font-semibold mt-0.5">
                    {mode === 'add' ? 'Preencha os campos abaixo para cadastrar no ERP.' : 'Altere os dados desejados com atualização automática em tempo real.'}
                  </p>
                </div>
              </div>
              
              <button
                onClick={onClose}
                className="p-2.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-2xl transition-all"
                title="Fechar"
              >
                <X size={20} />
              </button>
            </div>

            {/* Corpo do Formulário com Seções Visuais */}
            <div className="p-5 sm:p-7 overflow-y-auto flex-1 space-y-6 bg-slate-900/60 custom-scrollbar">
              
              {/* 1. SEÇÃO: IDENTIFICAÇÃO & DADOS PRINCIPAIS */}
              {groupedFields.mainCols.length > 0 && (
                <div className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="flex items-center gap-2 border-b border-white/5 pb-2.5">
                    <Tag size={15} className="text-sky-400" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-200">
                      1. Identificação & Informações Principais
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {groupedFields.mainCols.map(col => (
                      <div key={col} className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1 pl-1">
                          {getFieldLabel(col)}
                        </label>
                        {renderFieldInput(col)}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. SEÇÃO: PREÇOS, VALORES & ESTOQUE */}
              {groupedFields.financeCols.length > 0 && (
                <div className="bg-slate-950/70 border border-emerald-500/20 rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="flex items-center gap-2 border-b border-emerald-500/10 pb-2.5">
                    <DollarSign size={15} className="text-emerald-400" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-emerald-300">
                      2. Preços, Valores Financeiros & Estoque
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {groupedFields.financeCols.map(col => (
                      <div key={col} className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1 pl-1">
                          {getFieldLabel(col)}
                        </label>
                        {renderFieldInput(col)}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. SEÇÃO: ESPECIFICAÇÕES TÉCNICAS */}
              {groupedFields.techCols.length > 0 && (
                <div className="bg-slate-950/70 border border-purple-500/20 rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="flex items-center gap-2 border-b border-purple-500/10 pb-2.5">
                    <Layers size={15} className="text-purple-400" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-purple-300">
                      3. Especificações Técnicas & Detalhes do Produto
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {groupedFields.techCols.map(col => (
                      <div key={col} className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1 pl-1">
                          {getFieldLabel(col)}
                        </label>
                        {renderFieldInput(col)}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. SEÇÃO: DATAS & LOCALIZAÇÃO */}
              {groupedFields.dateLocCols.length > 0 && (
                <div className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="flex items-center gap-2 border-b border-white/5 pb-2.5">
                    <Calendar size={15} className="text-amber-400" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-200">
                      4. Datas, Loja & Localização
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {groupedFields.dateLocCols.map(col => (
                      <div key={col} className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1 pl-1">
                          {getFieldLabel(col)}
                        </label>
                        {renderFieldInput(col)}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 5. SEÇÃO: OBSERVAÇÕES & DEMAIS CAMPOS */}
              {(groupedFields.notesCols.length > 0 || groupedFields.otherCols.length > 0) && (
                <div className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="flex items-center gap-2 border-b border-white/5 pb-2.5">
                    <FileText size={15} className="text-indigo-400" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-200">
                      5. Observações & Informações Complementares
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {[...groupedFields.notesCols, ...groupedFields.otherCols].map(col => (
                      <div key={col} className="space-y-1.5">
                        <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1 pl-1">
                          {getFieldLabel(col)}
                        </label>
                        {renderFieldInput(col)}
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>

            {/* Footer com Ações Claras */}
            <div className="p-5 sm:p-7 border-t border-slate-800 bg-slate-950/90 flex flex-col sm:flex-row justify-between items-center gap-3 shrink-0">
              <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
                <Info size={14} className="text-sky-400" />
                <span>As alterações são sincronizadas e salvas automaticamente.</span>
              </div>
              <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:text-white hover:bg-slate-800 transition-all"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-black text-white bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 transition-all shadow-lg shadow-sky-500/25 active:scale-95"
                >
                  <Save size={15} />
                  <span>{mode === 'add' ? 'Cadastrar Registro' : 'Salvar Alterações'}</span>
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return null;
};

export default RowEditModal;

