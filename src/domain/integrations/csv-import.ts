import { and, eq } from "drizzle-orm";
import { withOrgTransaction } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";

export interface ParsedCsvRow {
  rowNumber: number;
  externalOrderId: string;
  orderNumber: string;
  customerEmail: string;
  customerName: string;
  sku: string;
  productName: string;
  quantity: number;
  unitPrice: string;
  currency: string;
  countryOfSale: string;
  purchasedAt: string;
  deliveredAt: string | null;
}

export interface CsvPreviewResult {
  totalRows: number;
  validRows: ParsedCsvRow[];
  errors: Array<{ rowNumber: number; field: string; message: string }>;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function previewOrdersCsv(csvText: string): CsvPreviewResult {
  const lines = csvText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      totalRows: 0,
      validRows: [],
      errors: [
        {
          rowNumber: 1,
          field: "file",
          message: "Le fichier CSV doit contenir une ligne d'en-tête et au moins une ligne de commande.",
        },
      ],
    };
  }

  const delimiter = lines[0].includes(";") && !lines[0].includes(",") ? ";" : ",";
  const headers = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());

  const idx = (name: string) => headers.indexOf(name);
  const required = [
    "external_order_id",
    "order_number",
    "customer_email",
    "customer_name",
    "sku",
    "product_name",
    "quantity",
    "unit_price",
    "currency",
    "purchased_at",
  ];

  const missingHeaders = required.filter((col) => idx(col) === -1);
  if (missingHeaders.length > 0) {
    return {
      totalRows: lines.length - 1,
      validRows: [],
      errors: [
        {
          rowNumber: 1,
          field: "headers",
          message: `Colonnes obligatoires manquantes : ${missingHeaders.join(", ")}`,
        },
      ],
    };
  }

  const validRows: ParsedCsvRow[] = [];
  const errors: Array<{ rowNumber: number; field: string; message: string }> = [];

  for (let i = 1; i < lines.length; i++) {
    const rowNumber = i + 1;
    const cols = splitCsvLine(lines[i], delimiter);
    const get = (name: string) => {
      const colIdx = idx(name);
      return colIdx >= 0 ? (cols[colIdx] ?? "").trim() : "";
    };

    const externalOrderId = get("external_order_id");
    const orderNumber = get("order_number").replace(/^#/, "").toUpperCase();
    const customerEmail = get("customer_email").toLowerCase();
    const customerName = get("customer_name");
    const sku = get("sku").toUpperCase();
    const productName = get("product_name");
    const qtyRaw = Number.parseInt(get("quantity"), 10);
    const priceNum = Number.parseFloat(get("unit_price").replace(",", "."));
    const currency = (get("currency") || "EUR").toUpperCase();
    const countryOfSale = (get("country_of_sale") || "FR").toUpperCase();
    const purchasedAt = get("purchased_at");
    const deliveredAt = get("delivered_at") || null;

    let hasError = false;
    if (!externalOrderId) {
      errors.push({ rowNumber, field: "external_order_id", message: "Identifiant externe manquant." });
      hasError = true;
    }
    if (!orderNumber) {
      errors.push({ rowNumber, field: "order_number", message: "Numéro de commande manquant." });
      hasError = true;
    }
    if (!customerEmail || !customerEmail.includes("@")) {
      errors.push({ rowNumber, field: "customer_email", message: "Email client invalide." });
      hasError = true;
    }
    if (!sku || !productName) {
      errors.push({ rowNumber, field: "sku", message: "SKU ou nom produit manquant." });
      hasError = true;
    }
    if (!Number.isInteger(qtyRaw) || qtyRaw < 1) {
      errors.push({ rowNumber, field: "quantity", message: "Quantité entière >= 1 requise." });
      hasError = true;
    }
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      errors.push({ rowNumber, field: "unit_price", message: "Prix unitaire décimal invalide." });
      hasError = true;
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      errors.push({ rowNumber, field: "currency", message: "Code devise ISO 4217 attendu (ex. EUR, USD)." });
      hasError = true;
    }
    if (Number.isNaN(Date.parse(purchasedAt))) {
      errors.push({ rowNumber, field: "purchased_at", message: "Date d'achat ISO invalide." });
      hasError = true;
    }

    if (!hasError) {
      validRows.push({
        rowNumber,
        externalOrderId,
        orderNumber,
        customerEmail,
        customerName: customerName || customerEmail,
        sku,
        productName,
        quantity: qtyRaw,
        unitPrice: priceNum.toFixed(2),
        currency,
        countryOfSale,
        purchasedAt,
        deliveredAt: deliveredAt && !Number.isNaN(Date.parse(deliveredAt)) ? deliveredAt : null,
      });
    }
  }

  return {
    totalRows: lines.length - 1,
    validRows,
    errors,
  };
}

export async function commitOrdersCsv(params: {
  organizationId: string;
  csvText: string;
  actorUserId: string;
  actorName: string;
}) {
  const preview = previewOrdersCsv(params.csvText);
  if (preview.validRows.length === 0) {
    return { importedOrders: 0, skippedOrders: 0, preview };
  }

  let importedOrders = 0;
  let skippedOrders = 0;

  await withOrgTransaction(params.organizationId, async (tx) => {
    for (const row of preview.validRows) {
      // Upsert customer
      let [customer] = await tx
        .select()
        .from(schema.customers)
        .where(
          and(
            eq(schema.customers.organizationId, params.organizationId),
            eq(schema.customers.email, row.customerEmail)
          )
        )
        .limit(1);

      if (!customer) {
        [customer] = await tx
          .insert(schema.customers)
          .values({
            organizationId: params.organizationId,
            email: row.customerEmail,
            fullName: row.customerName,
          })
          .returning();
      }

      // Upsert product
      let [product] = await tx
        .select()
        .from(schema.products)
        .where(
          and(
            eq(schema.products.organizationId, params.organizationId),
            eq(schema.products.sku, row.sku)
          )
        )
        .limit(1);

      if (!product) {
        [product] = await tx
          .insert(schema.products)
          .values({
            organizationId: params.organizationId,
            sku: row.sku,
            name: row.productName,
          })
          .returning();
      }

      // Check stable external_order_id
      const [existingOrder] = await tx
        .select()
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.organizationId, params.organizationId),
            eq(schema.orders.externalOrderId, row.externalOrderId)
          )
        )
        .limit(1);

      if (existingOrder) {
        skippedOrders += 1;
        continue;
      }

      const lineTotal = (Number.parseFloat(row.unitPrice) * row.quantity).toFixed(2);
      const [order] = await tx
        .insert(schema.orders)
        .values({
          organizationId: params.organizationId,
          customerId: customer.id,
          externalOrderId: row.externalOrderId,
          orderNumber: row.orderNumber,
          countryOfSale: row.countryOfSale,
          channel: "CSV",
          currency: row.currency,
          totalAmount: lineTotal,
          purchasedAt: new Date(row.purchasedAt),
          deliveredAt: row.deliveredAt ? new Date(row.deliveredAt) : null,
        })
        .returning();

      await tx.insert(schema.orderLines).values({
        organizationId: params.organizationId,
        orderId: order.id,
        productId: product.id,
        externalLineId: `${row.externalOrderId}_1`,
        quantity: row.quantity,
        unitPrice: row.unitPrice,
        currency: row.currency,
      });

      importedOrders += 1;
    }

    await tx
      .insert(schema.integrationConnections)
      .values({
        organizationId: params.organizationId,
        provider: "CSV",
        status: "CONNECTED",
        lastSyncAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          schema.integrationConnections.organizationId,
          schema.integrationConnections.provider,
        ],
        set: { status: "CONNECTED", lastSyncAt: new Date(), lastError: null },
      });

    await tx.insert(schema.auditEvents).values({
      organizationId: params.organizationId,
      actorType: "STAFF",
      actorUserId: params.actorUserId,
      actorName: params.actorName,
      action: `Import CSV exécuté (${importedOrders} importées, ${skippedOrders} déjà présentes)`,
      clientVisible: false,
      entityType: "integration",
      entityId: "CSV",
    });
  });

  return { importedOrders, skippedOrders, preview };
}
