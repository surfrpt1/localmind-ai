export type MarkdownBlock =
  | { type: 'code'; language: string; body: string }
  | { type: 'heading'; level: 1 | 2 | 3; body: string }
  | { type: 'list_item'; marker: string; body: string }
  | { type: 'blockquote'; body: string }
  | { type: 'paragraph'; body: string };

export type InlineSegment =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string }
  | { type: 'code'; text: string };

/**
 * Parses Markdown into structured blocks (fenced code, headings, lists, blockquotes, paragraphs).
 * Handles unclosed fenced code blocks gracefully during live token streaming.
 */
export function parseMarkdownBlocks(raw: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  let i = 0;
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length > 0) {
      const joined = paragraphLines.join('\n').trim();
      if (joined) {
        blocks.push({ type: 'paragraph', body: joined });
      }
      paragraphLines = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i];
    const fenceMatch = line.match(/^```([a-zA-Z0-9_+#.-]*)\s*$/);
    if (fenceMatch) {
      flushParagraph();
      const language = fenceMatch[1] || 'code';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].match(/^```\s*$/)) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].match(/^```\s*$/)) {
        i += 1;
      }
      blocks.push({ type: 'code', language, body: codeLines.join('\n') });
      continue;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      const level = headingMatch[1].length as 1 | 2 | 3;
      blocks.push({ type: 'heading', level, body: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    const bulletMatch = line.match(/^\s*[-*•]\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph();
      blocks.push({ type: 'list_item', marker: '•', body: bulletMatch[1] });
      i += 1;
      continue;
    }

    const orderedMatch = line.match(/^\s*(\d+\.)\s+(.+)$/);
    if (orderedMatch) {
      flushParagraph();
      blocks.push({ type: 'list_item', marker: orderedMatch[1], body: orderedMatch[2] });
      i += 1;
      continue;
    }

    const quoteMatch = line.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      flushParagraph();
      blocks.push({ type: 'blockquote', body: quoteMatch[1] });
      i += 1;
      continue;
    }

    if (line.trim() === '') {
      flushParagraph();
      i += 1;
      continue;
    }

    paragraphLines.push(line);
    i += 1;
  }

  flushParagraph();
  return blocks.length > 0 ? blocks : [{ type: 'paragraph', body: raw }];
}

/**
 * Parses inline **bold**, *italic*, and `inline code` segments without external dependencies.
 */
export function parseInlineSegments(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', text: text.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      segments.push({ type: 'code', text: token.slice(1, -1) });
    } else if (token.startsWith('**') && token.endsWith('**')) {
      segments.push({ type: 'bold', text: token.slice(2, -2) });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      segments.push({ type: 'italic', text: token.slice(1, -1) });
    } else {
      segments.push({ type: 'text', text: token });
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIndex) });
  }
  return segments.length > 0 ? segments : [{ type: 'text', text }];
}
