import { NextRequest } from "next/server";
import { fail, notFound, ok, serverError, unauthorized } from "@/lib/api-response";
import { hasAnyPermission, isAdminUser } from "@/lib/auth";
import { resolveCartContext } from "@/lib/cart";
import { pool, query, queryOne } from "@/lib/db";
import { ensureInvoiceForOrder } from "@/lib/orders";
import type { RowDataPacket } from "mysql2/promise";

function numberToIndianWords(amount: number): string {
  const whole = Math.round(amount);
  return `Rupees ${whole.toLocaleString("en-IN")} Only`;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user) {
      return unauthorized("Authentication required");
    }

    const isAdmin = isAdminUser(ctx.user);
    if (isAdmin) {
      if (!hasAnyPermission(ctx.user, ["ORDER_VIEW", "ORDER_EDIT", "MANAGE_ORDERS"])) {
        return fail("You do not have permission to view order receipts", 403);
      }
    } else if (ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const { orderNumber } = await context.params;
    const order = await queryOne<RowDataPacket & Record<string, unknown>>(
      isAdmin
        ? `SELECT o.*, c.first_name, c.last_name, c.email AS cust_email, c.phone AS cust_phone
           FROM orders o
           LEFT JOIN customers c ON c.id = o.customer_id
           WHERE o.order_number = ?
           LIMIT 1`
        : `SELECT o.*, c.first_name, c.last_name, c.email AS cust_email, c.phone AS cust_phone
           FROM orders o
           LEFT JOIN customers c ON c.id = o.customer_id
           WHERE o.order_number = ? AND o.customer_id = ?
           LIMIT 1`,
      isAdmin ? [orderNumber] : [orderNumber, ctx.customerId]
    );

    if (!order) {
      return notFound("Order not found");
    }

    let inv = await queryOne<RowDataPacket & Record<string, unknown>>(
      "SELECT * FROM invoices WHERE order_id = ? LIMIT 1",
      [order.id]
    );

    if (!inv) {
      const conn = await pool.getConnection();
      try {
        const custName =
          `${order.first_name || ""} ${order.last_name || ""}`.trim() ||
          `${ctx.user.firstName} ${ctx.user.lastName}`.trim();
        await ensureInvoiceForOrder(conn, Number(order.id), custName);
      } finally {
        conn.release();
      }
      inv = await queryOne<RowDataPacket & Record<string, unknown>>(
        "SELECT * FROM invoices WHERE order_id = ? LIMIT 1",
        [order.id]
      );
    }

    const [items, shop] = await Promise.all([
      query<RowDataPacket[]>(
        `SELECT oi.*, p.name AS joined_product_name, p.sku AS joined_sku,
                b.name AS joined_brand_name,
                pv.variant_name AS joined_variant_name
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
         LEFT JOIN brands b ON b.id = p.brand_id
         LEFT JOIN product_variants pv ON pv.id = oi.variant_id
         WHERE oi.order_id = ?
         ORDER BY oi.id ASC`,
        [order.id]
      ),
      queryOne<RowDataPacket>(
        "SELECT * FROM shop_location ORDER BY id DESC LIMIT 1"
      ),
    ]);

    let addr: Record<string, unknown> = {};
    try {
      if (order.delivery_address_json) {
        addr = JSON.parse(String(order.delivery_address_json));
      }
    } catch {
      addr = {};
    }

    const formattedAddress = [
      addr.addressLine1,
      addr.addressLine2,
      addr.landmark ? `Near ${addr.landmark}` : null,
      addr.city,
      addr.state,
      addr.postalCode,
    ]
      .filter(Boolean)
      .join(", ");

    const finalPayable = Number(order.final_payable_amount || 0);
    const totalTaxable = Number(inv?.total_taxable_value || finalPayable);
    const totalCgst = Number(inv?.total_cgst || 0);
    const totalSgst = Number(inv?.total_sgst || 0);
    const totalIgst = Number(inv?.total_igst || 0);

    return ok(
      {
        storeName: shop?.shop_name || "NOVA PETZLIFE",
        storeAddress:
          shop?.address_line ||
          "Kuravankonam Junction, Kuravankonam Ambalamukku Rd",
        storeCity: shop?.city || "Thiruvananthapuram",
        storeState: shop?.state || "Kerala",
        storeStateCode: "32",
        storePinCode: shop?.pin_code || "695003",
        storeGstin: process.env.STORE_GSTIN || "",
        storePhone: process.env.STORE_PHONE || "+91 98765 43200",
        invoiceNumber:
          inv?.invoice_number || `INV-${order.order_number}`,
        invoiceDate: inv?.created_at || order.created_at,
        orderNumber: order.order_number,
        orderDate: order.created_at,
        paymentMethod: order.payment_method,
        paymentStatus: order.payment_status,
        deliverySlot: order.delivery_slot || "Standard Local Delivery",
        placeOfSupply:
          order.place_of_supply ||
          (addr?.state ? String(addr.state) : `${shop?.state || "Kerala"} (32)`),
        reverseCharge: "No",
        customerName:
          inv?.customer_name ||
          String(addr.recipientName || "") ||
          `${order.first_name || ""} ${order.last_name || ""}`.trim(),
        customerPhone:
          String(addr.phone || order.cust_phone || ""),
        customerEmail: String(order.cust_email || (!isAdmin ? ctx.user.email : "") || ""),
        deliveryAddress: formattedAddress,
        items: items.map((it, idx) => {
          const qty = Number(it.quantity || 1);
          const unitPrice = Number(it.unit_price || 0);
          const lineTotal = Number(it.total_price ?? unitPrice * qty);
          const prodName =
            it.product_name ||
            it.joined_product_name ||
            "Pet Care Item";
          const variantLbl = it.joined_variant_name
            ? ` (${it.joined_variant_name})`
            : "";
          const taxableAmt = Number(it.taxable_amount ?? lineTotal);
          const cgstR = Number(it.cgst_rate ?? (Number(it.tax_rate || 0) / 2));
          const sgstR = Number(it.sgst_rate ?? (Number(it.tax_rate || 0) / 2));
          const igstR = Number(it.igst_rate ?? 0);
          const itemTax = Number(it.tax_amount || 0);
          const totalRate = cgstR + sgstR + igstR;
          const cgstAmt =
            totalRate > 0 && cgstR > 0
              ? Math.round(((itemTax * cgstR) / totalRate) * 100) / 100
              : 0;
          const sgstAmt =
            totalRate > 0 && sgstR > 0
              ? Math.round((itemTax - cgstAmt) * 100) / 100
              : 0;
          const igstAmt =
            igstR > 0 ? Math.round(itemTax * 100) / 100 : 0;
          return {
            itemNumber: idx + 1,
            productName: `${prodName}${variantLbl}`,
            brandName: it.brand_name || it.joined_brand_name || "Novapetz",
            sku: it.sku || it.joined_sku || "-",
            hsnCode: it.hsn_code || null,
            quantity: qty,
            unitPrice,
            taxableAmount: taxableAmt,
            cgstRate: cgstR,
            cgstAmount: cgstAmt,
            sgstRate: sgstR,
            sgstAmount: sgstAmt,
            igstRate: igstR,
            igstAmount: igstAmt,
            grossTotal: lineTotal,
            returnPolicySummary: "7-Day Return Policy",
          };
        }),
        totalTaxableValue: totalTaxable,
        totalCgst,
        totalSgst,
        totalIgst,
        discountAmount: Number(order.discount_amount || 0),
        deliveryCharge: Number(order.delivery_charge || 0),
        codFee: Number(order.cod_fee || 0),
        grandTotal: Number(order.total_amount || finalPayable),
        finalPayableAmount: finalPayable,
        amountInWords: numberToIndianWords(finalPayable),
        documentType: inv?.document_type || "ORDER_RECEIPT",
      },
      "Invoice fetched"
    );
  } catch (err) {
    console.error("Order invoice error:", err);
    return serverError("Failed to fetch invoice");
  }
}
