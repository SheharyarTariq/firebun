import { normalisePhone } from "@/utils/helper";

/**
 * A link that opens WhatsApp with `text` typed in and nothing sent: to `phone` when given,
 * otherwise WhatsApp asks who it is for. It wants the number in international form.
 */
export function whatsappLink(text: string, phone?: string | null): string {
  const digits = phone ? normalisePhone(phone) : "";
  // "0300…" and "300…" are the same Pakistani mobile; wa.me would read the second as abroad.
  const international = digits.startsWith("0") ? `92${digits.slice(1)}` : /^3\d{9}$/.test(digits) ? `92${digits}` : digits;
  return `https://wa.me/${international}?text=${encodeURIComponent(text)}`;
}
