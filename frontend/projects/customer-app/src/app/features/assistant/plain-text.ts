/**
 * Replies are shown as plain text (never as HTML) so model output cannot inject markup. Models still slip into
 * Markdown now and then; this removes the formatting symbols so they do not appear literally, and keeps the line
 * breaks. Arithmetic such as `2 * 3` is left alone.
 */
export function plainText(reply: string): string {
  return reply
    .replace(/\r\n?/g, '\n')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/(^|[\s(])\*(?!\s)(.+?)\*(?=[\s.,!?;:)]|$)/gm, '$1$2')
    .replace(/^[ \t]*[*-][ \t]+/gm, '• ')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
