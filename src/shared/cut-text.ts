export const cutText = (text: string, limit = Infinity): string =>
  (text.length > limit ? `${text.slice(0, limit)}… (cut: ${limit} of ${text.length} characters; read more with \`maxLength\`)` : text);
