'use client';

import React from 'react';

import { safeExternalUrl } from '@/lib/application/child-links';
import { parseMarkdown, type InlineSpan } from '../lib/markdown';
import { MermaidDiagram } from './MermaidDiagram';
import { SvgDiagram } from './SvgDiagram';
import { XYFlowDiagram } from './XYFlowDiagram';

/** Threads a chat message id + apply handler down to the xyflow graph editor. */
export interface GraphEditContext {
  messageId: string;
  /** True while an agent run, offline, or a sync conflict blocks edits. */
  disabled: boolean;
  onApply: (messageId: string, originalSource: string, newSource: string) => void;
}

function renderSpans(
  spans: InlineSpan[],
  isDark: boolean,
  childMode: boolean,
  onExternalLink?: (href: string) => void,
): React.ReactNode[] {
  return spans.map((span, idx) => {
    switch (span.kind) {
      case 'strong':
        return (
          <strong
            key={idx}
            className={`font-semibold ${isDark ? 'text-[#f8f2e8]' : 'text-[#2a221b]'}`}
          >
            {span.text}
          </strong>
        );
      case 'em':
        return (
          <em key={idx} className="italic">
            {span.text}
          </em>
        );
      case 'code':
        return (
          <code
            key={idx}
            className={`font-mono text-[12px] px-1 py-0.5 rounded ${
              isDark
                ? 'bg-[#3d4459] text-[#eadcf6]'
                : 'bg-[#ebe2d3] text-[#4d3c2e]'
            }`}
          >
            {span.text}
          </code>
        );
      case 'link': {
        const href = safeExternalUrl(span.href);
        if (!href) return <span key={idx}>{span.text}</span>;
        if (childMode) {
          return (
            <button
              key={idx}
              type="button"
              className="underline underline-offset-2 break-all"
              onClick={() => onExternalLink?.(href)}
              aria-label={`Ask a grown-up before opening ${span.text}`}
            >
              {span.text}
            </button>
          );
        }
        return (
          <a
            key={idx}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 break-all"
          >
            {span.text}
          </a>
        );
      }
      default:
        return <React.Fragment key={idx}>{span.text}</React.Fragment>;
    }
  });
}

export function MarkdownText({
  content,
  isDark = false,
  graphEdit,
  childMode = false,
  onExternalLink,
}: {
  content: string;
  isDark?: boolean;
  graphEdit?: GraphEditContext;
  childMode?: boolean;
  onExternalLink?: (href: string) => void;
}) {
  const bodyColor = isDark ? 'text-[#e5dfda]' : 'text-[#3f342a]';
  const headingColor = isDark ? 'text-[#f7f1e7]' : 'text-[#2c231c]';

  const blocks = parseMarkdown(content).map((block, idx) => {
    if (block.kind === 'heading') {
      const cls = `font-semibold pt-1 ${headingColor} ${
        childMode
          ? 'font-display child-heading'
          : block.level === 1
            ? 'font-display text-[16px]'
            : block.level === 2
              ? 'font-display text-[15px]'
              : 'text-[13px]'
      }`;
      const Tag = (`h${Math.min(block.level + 2, 6)}`) as keyof React.JSX.IntrinsicElements;
      return (
        <Tag key={idx} className={cls}>
          {renderSpans(block.spans, isDark, childMode, onExternalLink)}
        </Tag>
      );
    }
    if (block.kind === 'list') {
      const listCls = `${
        block.ordered ? 'list-decimal' : 'list-disc'
      } pl-5 space-y-1 text-[13px] leading-relaxed ${bodyColor}`;
      const items = block.items.map((item, i) => (
        <li key={i}>{renderSpans(item, isDark, childMode, onExternalLink)}</li>
      ));
      return block.ordered ? (
        <ol key={idx} className={listCls}>
          {items}
        </ol>
      ) : (
        <ul key={idx} className={listCls}>
          {items}
        </ul>
      );
    }
    if (block.kind === 'code') {
      if (block.lang.toLowerCase() === 'xyflow') return <XYFlowDiagram key={`${idx}-${block.text}`} source={block.text} isDark={isDark} editContext={graphEdit} />;
      if (block.lang.toLowerCase() === 'mermaid') return <MermaidDiagram key={`${idx}-${block.text}`} source={block.text} isDark={isDark} />;
      if (block.lang.toLowerCase() === 'svg') return <SvgDiagram key={`${idx}-${block.text}`} source={block.text} isDark={isDark} />;
      return (
        <pre
          key={idx}
          className={`overflow-auto rounded-lg p-2.5 font-mono text-[12px] leading-relaxed ${
            isDark ? 'bg-[#3d4459] text-[#eadcf6]' : 'bg-[#ebe2d3] text-[#4d3c2e]'
          }`}
        >
          <code>{block.text}</code>
        </pre>
      );
    }
    return (
      <p key={idx} className={`text-[13px] leading-relaxed ${bodyColor}`}>
        {renderSpans(block.spans, isDark, childMode, onExternalLink)}
      </p>
    );
  });

  return <div className="space-y-1.5">{blocks}</div>;
}
