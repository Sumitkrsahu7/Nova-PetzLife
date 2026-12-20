import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export const ALLOWED_TICKET_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "WAITING_FOR_CUSTOMER",
  "RESOLVED",
  "CLOSED",
] as const;

export type TicketStatus = (typeof ALLOWED_TICKET_STATUSES)[number];

export interface AdminSupportTicketDetail {
  id: number;
  ticketNumber: string;
  customerId: number;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  orderId: number | null;
  orderNumber?: string;
  subject: string;
  priority: string;
  status: string;
  assignedTo?: string;
  messages: {
    id: number;
    senderType: string;
    senderId: string;
    message: string;
    attachmentUrl?: string;
    createdAt: string;
  }[];
  createdAt: string;
  updatedAt: string;
}

export async function loadAdminTicketDetail(
  idOrTicketNumber: string
): Promise<AdminSupportTicketDetail | null> {
  const trimmed = decodeURIComponent(idOrTicketNumber || "").trim();
  if (!trimmed) return null;

  const isNumericId = /^\d+$/.test(trimmed);
  const t = await queryOne<RowDataPacket>(
    `SELECT t.*,
            COALESCE(NULLIF(TRIM(CONCAT(COALESCE(c.first_name,''), ' ', COALESCE(c.last_name,''))), ''),
                     NULLIF(TRIM(CONCAT(COALESCE(u.first_name,''), ' ', COALESCE(u.last_name,''))), ''),
                     'Customer') AS full_customer_name,
            COALESCE(c.email, u.email) AS customer_email,
            COALESCE(c.phone, u.phone) AS customer_phone,
            o.order_number
     FROM support_tickets t
     LEFT JOIN customers c ON c.id = t.customer_id
     LEFT JOIN users u ON u.id = c.user_id
     LEFT JOIN orders o ON o.id = t.order_id
     WHERE ${isNumericId ? "t.id = ?" : "UPPER(t.ticket_number) = UPPER(?)"}
     LIMIT 1`,
    [isNumericId ? Number(trimmed) : trimmed]
  );

  if (!t) return null;

  const messages = await query<RowDataPacket[]>(
    `SELECT id, sender_type, sender_id, message, attachment_url, created_at
     FROM support_messages
     WHERE ticket_id = ?
     ORDER BY created_at ASC, id ASC`,
    [t.id]
  );

  return {
    id: Number(t.id),
    ticketNumber: t.ticket_number,
    customerId: Number(t.customer_id),
    customerName: String(t.full_customer_name || "Customer").trim(),
    customerEmail: t.customer_email || null,
    customerPhone: t.customer_phone || null,
    orderId: t.order_id !== null && t.order_id !== undefined ? Number(t.order_id) : null,
    orderNumber: t.order_number || undefined,
    subject: t.subject,
    priority: t.priority,
    status: t.status,
    assignedTo: t.assigned_to || undefined,
    messages: messages.map((m) => ({
      id: Number(m.id),
      senderType: String(m.sender_type || "CUSTOMER").toUpperCase(),
      senderId: m.sender_id || "",
      message: m.message,
      attachmentUrl: m.attachment_url || undefined,
      createdAt: m.created_at,
    })),
    createdAt: t.created_at,
    updatedAt: t.updated_at,
  };
}
