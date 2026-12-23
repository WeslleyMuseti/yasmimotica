/**
 * Utilitários compartilhados de Gestão de Entrega, Métricas por Loja,
 * Itens de Ajuste Personalizáveis e Estado Pendente de Entrega da OS.
 *
 * Mantém 100% de compatibilidade com registros legados e sincronização
 * simétrica de aliases conforme AGENTS.md.
 */

export const DEFAULT_ADJUSTMENT_ITEMS = [
  "Documento com foto do Titular (RG/CPF)",
  "Comprovante de residência do Titular",
  "Documento com foto do Responsável",
  "Comprovante de residência do Responsável",
  "Dados cadastrais / Telefone / WhatsApp",
  "Dados do Responsável Legal / Financeiro",
  "Dioptria / Grau / Receita Médica",
  "Armação / Lente / Marca / Tratamento",
  "Condição de Pgto / Valor de Entrada",
  "Outro ajuste necessário"
];

export const ADJUSTMENT_OPTIONS_STORAGE_KEY = "yasmin_os_adjustment_options_v1";
export const ADJUSTMENT_OPTIONS_METADATA_DOC = "os_adjustment_options";

/**
 * Normaliza uma lista de opções de ajuste removendo vazios e duplicatas (case-insensitive).
 */
export const normalizeAdjustmentOptionsList = (items) => {
  if (!Array.isArray(items)) return [...DEFAULT_ADJUSTMENT_ITEMS];
  const seen = new Set();
  const result = [];
  for (const raw of items) {
    const label = String(raw || "").trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(label);
  }
  return result;
};

/**
 * Adiciona uma nova opção de ajuste à lista, impedindo entradas vazias ou duplicadas.
 */
export const addAdjustmentOption = (currentList = [], newLabel = "") => {
  const cleaned = String(newLabel || "").trim();
  const baseList = normalizeAdjustmentOptionsList(currentList);
  if (!cleaned) {
    return { list: baseList, added: false, reason: "empty" };
  }
  const exists = baseList.some(item => item.toLowerCase() === cleaned.toLowerCase());
  if (exists) {
    return { list: baseList, added: false, reason: "duplicate" };
  }
  return { list: [...baseList, cleaned], added: true, reason: null, label: cleaned };
};

/**
 * Remove uma opção de ajuste da lista (match case-insensitive).
 */
export const removeAdjustmentOption = (currentList = [], labelToRemove = "") => {
  const target = String(labelToRemove || "").trim().toLowerCase();
  const baseList = normalizeAdjustmentOptionsList(currentList);
  if (!target) return baseList;
  return baseList.filter(item => item.toLowerCase() !== target);
};

/**
 * Extrai de forma segura e retrocompatível todas as datas ligadas à Gestão de Entrega da OS:
 * - dtEntrega (Previsão de Entrega)
 * - dtChegada (Data de Chegada na loja / retorno do laboratório)
 * - dtRetirada (Data de Retirada / entrega efetiva ao cliente)
 */
export const extractOSDeliveryDates = (sale = {}, resolvedStatus = "") => {
  if (!sale || typeof sale !== "object") {
    return { dtEntrega: "", dtChegada: "", dtRetirada: "" };
  }

  const statusNorm = String(resolvedStatus || sale["STATUS_OS"] || sale["SITUAÇÃO"] || "").trim();
  const isDelivered =
    statusNorm === "Entregue" ||
    statusNorm === "Pago" ||
    statusNorm === "PAGO" ||
    statusNorm === "Concluído";

  const dtEntrega =
    sale["DATA ENTREGA ÓCULOS"] ||
    sale["DATA_ENTREGA"] ||
    sale["PREVISAO_ENTREGA"] ||
    sale["Previsão Entrega"] ||
    sale["dataEntrega"] ||
    sale["DATA VENCIMENTO"] ||
    "";

  const dtChegada =
    sale["DATA_CHEGADA"] ||
    sale["DATA_CHEGADA_LOJA"] ||
    sale["DATA DE CHEGADA"] ||
    sale["Data de Chegada"] ||
    sale["dataChegada"] ||
    sale["data_chegada"] ||
    "";

  const dtRetirada =
    sale["DATA_RETIRADA"] ||
    sale["DATA DE RETIRADA"] ||
    sale["Data de Retirada"] ||
    sale["dataRetirada"] ||
    sale["data_retirada"] ||
    sale["DATA_ENTREGA_REAL"] ||
    sale["DATA_BAIXA_ENTREGA"] ||
    (isDelivered
      ? (sale["DATA_RECEBIMENTO"] || sale["DATA ENTREGA ÓCULOS"] || sale["DATA_ENTREGA"] || "")
      : "");

  return {
    dtEntrega: dtEntrega ? String(dtEntrega).trim() : "",
    dtChegada: dtChegada ? String(dtChegada).trim() : "",
    dtRetirada: dtRetirada ? String(dtRetirada).trim() : ""
  };
};

/**
 * Gera payload com sincronização simétrica de todos os aliases de Gestão de Entrega.
 * Sempre atualiza todos os campos correspondentes em conjunto para evitar divergência com dados legados.
 */
export const buildDeliveryDatesPayload = ({
  dataEntrega,
  dataChegada,
  dataRetirada,
  quemRetirou,
  obsEntrega
} = {}) => {
  const payload = {};

  if (dataEntrega !== undefined) {
    const val = String(dataEntrega || "").trim();
    payload["DATA ENTREGA ÓCULOS"] = val;
    payload["DATA_ENTREGA"] = val;
    payload["PREVISAO_ENTREGA"] = val;
    payload["Previsão Entrega"] = val;
    payload["dataEntrega"] = val;
  }

  if (dataChegada !== undefined) {
    const val = String(dataChegada || "").trim();
    payload["DATA_CHEGADA"] = val;
    payload["DATA_CHEGADA_LOJA"] = val;
    payload["DATA DE CHEGADA"] = val;
    payload["Data de Chegada"] = val;
    payload["dataChegada"] = val;
    payload["data_chegada"] = val;
  }

  if (dataRetirada !== undefined) {
    const val = String(dataRetirada || "").trim();
    payload["DATA_RETIRADA"] = val;
    payload["DATA DE RETIRADA"] = val;
    payload["Data de Retirada"] = val;
    payload["dataRetirada"] = val;
    payload["data_retirada"] = val;
    payload["DATA_ENTREGA_REAL"] = val;
    payload["DATA_BAIXA_ENTREGA"] = val;
    if (val) {
      payload["DATA_RECEBIMENTO"] = val;
    }
  }

  if (quemRetirou !== undefined) {
    payload["QUEM_RETIROU"] = String(quemRetirou || "").trim();
  }

  if (obsEntrega !== undefined) {
    payload["OBS_ENTREGA"] = String(obsEntrega || "").trim();
  }

  return payload;
};

/**
 * Gera payload simétrico do 2º Confere (somente admins),
 * movendo a OS para "Pendente de Entrega" (layout branco).
 */
export const buildSecondCheckPayload = ({
  username = "Administrador",
  timestampStr = ""
} = {}) => {
  const stamp = timestampStr || (new Date().toLocaleDateString("pt-BR") + " " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
  return {
    STATUS_OS: "Pendente de Entrega",
    SITUAÇÃO: "Pendente",
    COR_SEMAFORO: "Branco",
    SEGUNDO_CONFERE: true,
    SEGUNDA_CONFERENCIA: "Sim",
    PENDENTE_ENTREGA: true,
    segundoConfere: true,
    pendenteEntrega: true,
    DATA_SEGUNDO_CONFERE: stamp,
    SEGUNDO_CONFERE_POR: username || "Administrador"
  };
};

/**
 * Limpa flags do 2º Confere quando o admin recua a OS para etapas anteriores à entrega.
 */
export const clearSecondCheckPayload = () => ({
  SEGUNDO_CONFERE: false,
  SEGUNDA_CONFERENCIA: "Não",
  PENDENTE_ENTREGA: false,
  segundoConfere: false,
  pendenteEntrega: false
});

/**
 * Determina se uma OS está em "Pendente de Entrega" (layout branco nos cards).
 * Somente retorna true DEPOIS do 2º Confere (realizado por admins) e enquanto
 * a OS ainda não tiver sido entregue ou cancelada.
 */
export const isOSPendingDelivery = (order) => {
  if (!order) return false;
  const status = String(order.status || order.STATUS_OS || order.SITUAÇÃO || "").trim();
  if (status === "Entregue" || status === "Cancelada") return false;
  if (status === "Pendente de Entrega" || status === "PENDENTE DE ENTREGA") return true;
  const raw = order.raw || order;
  return Boolean(
    order.segundoConfere === true ||
    order.pendenteEntrega === true ||
    raw["SEGUNDO_CONFERE"] === true ||
    raw["SEGUNDA_CONFERENCIA"] === "Sim" ||
    raw["PENDENTE_ENTREGA"] === true ||
    raw["segundoConfere"] === true ||
    raw["pendenteEntrega"] === true
  );
};

/**
 * Normaliza o nome de unidade/loja para comparação segura.
 */
const normalizeUnitKey = (u) =>
  String(u || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

/**
 * Calcula todos os contadores/métricas da Gestão de OS respeitando a loja selecionada.
 */
export const computeOSStats = (allOrders = [], selectedUnit = "ALL") => {
  const list = Array.isArray(allOrders) ? allOrders : [];
  const unitFilter = String(selectedUnit || "ALL").trim();
  const scopedOrders =
    !unitFilter || unitFilter === "ALL"
      ? list
      : list.filter(o => normalizeUnitKey(o?.unit) === normalizeUnitKey(unitFilter));

  const total = scopedOrders.length;
  const aguardandoConfirmacao = scopedOrders.filter(o => o.status === "Aguardando Confirmação").length;
  const pendenteAjuste = scopedOrders.filter(o => o.status === "Pendente de Correção" || o.isAdjustmentPending).length;
  const ajustadas = scopedOrders.filter(o => o.status === "Ajustada / Editada" || o.corSemaforo === "Roxo" || o.isAdjustmentDone).length;
  const noLab = scopedOrders.filter(o => o.status === "No Laboratório" || o.status === "Aguardando Lente").length;
  const emProducao = scopedOrders.filter(o => o.status === "Em Produção").length;
  const pronto = scopedOrders.filter(o => o.status === "Pronto para Retirada").length;
  const pendenteEntrega = scopedOrders.filter(o => isOSPendingDelivery(o)).length;
  const entregues = scopedOrders.filter(o => o.status === "Entregue").length;
  const atrasadas = scopedOrders.filter(o => o.isDelayed).length;
  const confirmadas = scopedOrders.filter(o => o.isConfirmed).length;
  const pendentes = scopedOrders.filter(o => o.isPending).length;

  return {
    total,
    aguardandoConfirmacao,
    pendenteAjuste,
    ajustadas,
    noLab,
    emProducao,
    pronto,
    pendenteEntrega,
    entregues,
    atrasadas,
    confirmadas,
    pendentes
  };
};
