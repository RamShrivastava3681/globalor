import { scanTable, deleteItem, batchDeleteItems, TABLES } from "../db/client.js";
import { config } from "../config.js";

const TARGET_NAME = "TRUPER S.A DE C.V";

function matchName(item: any): boolean {
  const name = String(item?.name ?? "").trim();
  return name.toLowerCase() === TARGET_NAME.toLowerCase();
}

async function main() {
  console.log(`Searching for customer "${TARGET_NAME}"...`);

  const [debtors, customers] = await Promise.all([
    scanTable<any>(TABLES.DEBTORS).catch(() => [] as any[]),
    scanTable<any>(TABLES.CUSTOMERS).catch(() => [] as any[]),
  ]);

  const matches = [...debtors, ...customers].filter(matchName);

  if (matches.length === 0) {
    console.log(`No customer found with name "${TARGET_NAME}". Nothing to delete.`);
    return;
  }

  if (matches.length > 1) {
    console.error(`Multiple customers found with name "${TARGET_NAME}" — aborting to avoid deleting the wrong record:`);
    for (const m of matches) {
      console.error(`  id=${m.id}, table=${m._table ?? "unknown"}, company_id=${m.company_id}, name=${m.name}`);
    }
    process.exit(1);
  }

  const customer = matches[0];
  const customerId = customer.id;
  const companyId = customer.company_id;
  const sourceTable = debtors.includes(customer) ? TABLES.DEBTORS : TABLES.CUSTOMERS;

  console.log(`\nFound customer:`);
  console.log(`  id: ${customerId}`);
  console.log(`  name: ${customer.name}`);
  console.log(`  company_id: ${companyId}`);
  console.log(`  source table: ${sourceTable}`);
  console.log(`  full record:`, JSON.stringify(customer, null, 2));

  // ── Delete all bulk payments for this customer ──
  console.log(`\nScanning payments for customer_id=${customerId}...`);
  const allPayments = await scanTable<any>(TABLES.PAYMENTS).catch(() => [] as any[]);
  const paymentIds = allPayments
    .filter((p) => p.customer_id === customerId && (!companyId || p.company_id === companyId || !p.company_id))
    .map((p) => p.id);

  console.log(`Found ${paymentIds.length} payment record(s) to delete.`);
  if (paymentIds.length > 0) {
    await batchDeleteItems(TABLES.PAYMENTS, paymentIds.map((id) => ({ id })));
    console.log(`Deleted ${paymentIds.length} payment record(s).`);
  }

  // ── Delete all invoices for this customer ──
  console.log(`\nScanning invoices for customer_id/debtor_id=${customerId}...`);
  const allInvoices = await scanTable<any>(TABLES.INVOICES).catch(() => [] as any[]);
  const invoiceIds = allInvoices
    .filter(
      (inv) =>
        (inv.customer_id === customerId || inv.debtor_id === customerId) &&
        (!companyId || inv.company_id === companyId || !inv.company_id),
    )
    .map((inv) => inv.id);

  console.log(`Found ${invoiceIds.length} invoice(s) to delete.`);
  if (invoiceIds.length > 0) {
    await batchDeleteItems(TABLES.INVOICES, invoiceIds.map((id) => ({ id })));
    console.log(`Deleted ${invoiceIds.length} invoice(s).`);
  }

  // ── Delete the customer record ──
  console.log(`\nDeleting customer record from ${sourceTable}...`);
  await deleteItem(TABLES.DEBTORS, { id: customerId }).catch(() => {});
  await deleteItem(TABLES.CUSTOMERS, { id: customerId }).catch(() => {});
  console.log(`Deleted customer record.`);

  console.log(`\nDone. Summary:`);
  console.log(`  Customer "${TARGET_NAME}" (id=${customerId}): deleted`);
  console.log(`  Payments deleted: ${paymentIds.length}`);
  console.log(`  Invoices deleted: ${invoiceIds.length}`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
