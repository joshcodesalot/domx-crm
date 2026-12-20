const TRANSLATION_LABEL = /^(?:translation|translated(?:\s+text)?|übersetzung|uebersetzung|german|english|deutsch|englisch)\s*:\s*/i;

export function cleanReplyWrappers(value: string): string {
  let text = value.trim();
  const fenced = text.match(/^```(?:json|text|markdown)?\s*([\s\S]*?)```$/i);
  if (fenced) text = fenced[1].trim();
  text = text.replace(TRANSLATION_LABEL, '').trim();
  if (
    (text.startsWith('"') && text.endsWith('"') && text.length > 1) ||
    (text.startsWith('“') && text.endsWith('”') && text.length > 1)
  ) {
    const inner = text.slice(1, -1).trim();
    if (inner) text = inner;
  }
  return text.trim();
}
