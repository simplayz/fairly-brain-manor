'use client';

import React from 'react';

function renderInline(text: string, isDark: boolean): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong
          key={idx}
          className={`font-semibold ${isDark ? 'text-[#f8f2e8]' : 'text-[#2a221b]'}`}
        >
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className={`font-mono text-[12px] px-1 py-0.5 rounded ${
            isDark
              ? 'bg-[#3d4459] text-[#eadcf6]'
              : 'bg-[#ebe2d3] text-[#4d3c2e]'
          }`}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function MarkdownText({
  content,
  isDark = false,
}: {
  content: string;
  isDark?: boolean;
}) {
  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  const bodyColor = isDark ? 'text-[#e5dfda]' : 'text-[#3f342a]';
  const headingColor = isDark ? 'text-[#f7f1e7]' : 'text-[#2c231c]';

  const flushList = (key: string) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul
        key={key}
        className={`list-disc pl-5 space-y-1 text-[13px] leading-relaxed ${bodyColor}`}
      >
        {listItems.map((li, i) => (
          <li key={i}>{renderInline(li, isDark)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`list-${idx}`);
      return;
    }
    if (line.startsWith('- ') || line.startsWith('* ') || /^\d+\.\s/.test(line)) {
      listItems.push(line.replace(/^(-|\*|\d+\.)\s+/, ''));
      return;
    }
    flushList(`list-before-${idx}`);
    if (line.startsWith('### ')) {
      blocks.push(
        <h4 key={idx} className={`font-semibold text-[13px] pt-1 ${headingColor}`}>
          {renderInline(line.slice(4), isDark)}
        </h4>,
      );
    } else if (line.startsWith('## ')) {
      blocks.push(
        <h3
          key={idx}
          className={`font-display text-[15px] font-semibold pt-1 ${headingColor}`}
        >
          {renderInline(line.slice(3), isDark)}
        </h3>,
      );
    } else if (line.startsWith('# ')) {
      blocks.push(
        <h3
          key={idx}
          className={`font-display text-[16px] font-semibold pt-1 ${headingColor}`}
        >
          {renderInline(line.slice(2), isDark)}
        </h3>,
      );
    } else {
      blocks.push(
        <p key={idx} className={`text-[13px] leading-relaxed ${bodyColor}`}>
          {renderInline(line, isDark)}
        </p>,
      );
    }
  });
  flushList('list-end');

  return <div className="space-y-1.5">{blocks}</div>;
}
