/**
 * Stable query/mutation keys for admin client hooks (drishx-client-api skill).
 * Add entries when introducing feature hooks — keep aligned with real api modules.
 */

export const QUERY_REGISTRY = {
  getLoyaltySettings: "getLoyaltySettings",
  getLoyaltyCustomers: "getLoyaltyCustomers",
  getOrders: "getOrders",
  getOrder: "getOrder",
  getAdminNegotiationConfig: "getAdminNegotiationConfig",
  getAdminCartQuote: "getAdminCartQuote",
  getOrdersOverview: "getOrdersOverview",
  getCustomers: "getCustomers",
  getCustomer: "getCustomer",
  getFinanceParty: "getFinanceParty",
  getCustomerChangeHistory: "getCustomerChangeHistory",
  getReturns: "getReturns",
  getInvoices: "getInvoices",
  getLensPowerRanges: "getLensPowerRanges",
  getLensProduct: "getLensProduct",
  getLensProductVariant: "getLensProductVariant",
  getLensAttributes: "getLensAttributes",
  getLensProductMatrixStock: "getLensProductMatrixStock",
  getProductSkuGroups: "getProductSkuGroups",
  getAllProductSkuGroups: "getAllProductSkuGroups",
  getProductSkuGroup: "getProductSkuGroup",
  getCatalogSellRows: "getCatalogSellRows",
  getCatalogParents: "getCatalogParents",
  getCatalogStockPowers: "getCatalogStockPowers",
  getCatalogStockTransactions: "getCatalogStockTransactions",
  getPurchaseOrderWizard: "getPurchaseOrderWizard",
  getOrderModifications: "getOrderModifications",
  getSupplierProductAliases: "getSupplierProductAliases",
  getSupplierPhraseMaps: "getSupplierPhraseMaps",
  getSupplierUnknownPhrases: "getSupplierUnknownPhrases",
  searchSupplierMapVariants: "searchSupplierMapVariants",
} as const;

export const MUTATION_REGISTRY = {
  updateLoyaltySettings: "updateLoyaltySettings",
  createOrder: "createOrder",
  createCustomer: "createCustomer",
  updateCustomer: "updateCustomer",
  setCustomerAccountAction: "setCustomerAccountAction",
  verifyCustomerGst: "verifyCustomerGst",
  clearCustomerGstVerification: "clearCustomerGstVerification",
  verifyCustomerAddress: "verifyCustomerAddress",
  createWalkInCustomer: "createWalkInCustomer",
  createLensPowerRange: "createLensPowerRange",
  updateLensPowerRange: "updateLensPowerRange",
  updateLensProductParent: "updateLensProductParent",
  updateLensProductVariant: "updateLensProductVariant",
  addLensProductVariants: "addLensProductVariants",
  correctReturnStock: "correctReturnStock",
  importSupplierProductAliases: "importSupplierProductAliases",
  patchSupplierProductAlias: "patchSupplierProductAlias",
  upsertSupplierPhraseMap: "upsertSupplierPhraseMap",
  deleteSupplierPhraseMap: "deleteSupplierPhraseMap",
} as const;

export type QueryRegistryKey =
  (typeof QUERY_REGISTRY)[keyof typeof QUERY_REGISTRY];

export type MutationRegistryKey =
  (typeof MUTATION_REGISTRY)[keyof typeof MUTATION_REGISTRY];
