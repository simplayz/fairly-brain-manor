import { describe, expect, it } from 'vitest';
import { MAX_SVG_CHARS, validateSvgSource } from '@/lib/svg-safe';

const ok = (source: string) => expect(validateSvgSource(source).ok, source).toBe(true);
const rejected = (source: string) => expect(validateSvgSource(source).ok, source).toBe(false);

describe('validateSvgSource (untrusted SVG fences)', () => {
  it('accepts plain bounded SVG with internal references', () => {
    ok('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="10" height="10" fill="#abc"/></svg>');
    ok('<svg><defs><linearGradient id="g"/></defs><a href="#g"><text>ok</text></a></svg>');
    ok('<svg viewBox="0 0 4096 4096"><circle r="5"/></svg>');
  });

  it('rejects scripts, event handlers, external references and declarations', () => {
    rejected('<svg><script>alert(1)</script></svg>');
    rejected('<svg onload="alert(1)"></svg>');
    rejected('<svg><rect width="1" height="1" onclick="x()"/></svg>');
    rejected('<svg><a href="javascript:alert(1)">x</a></svg>');
    rejected('<svg><image href="https://evil.example/x.png"/></svg>');
    rejected('<svg><use xlink:href="http://evil.example/x.svg#a"/></svg>');
    rejected('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>');
    rejected('<?xml-stylesheet type="text/xsl" href="evil.xsl"?><svg/>');
    rejected('<svg><foreignObject><div/></foreignObject></svg>');
    rejected('<svg><rect style="fill:url(https://evil.example/x)"/></svg>');
    rejected('<svg><rect style="background:url(//evil.example/x)"/></svg>');
    rejected('not an svg at all');
    rejected('');
  });

  it('enforces the source size and declared-dimension caps', () => {
    rejected(`<svg viewBox="0 0 10 10">${'a'.repeat(MAX_SVG_CHARS)}</svg>`);
    rejected('<svg viewBox="0 0 999999 100"></svg>');
    rejected('<svg width="99999" height="10"></svg>');
    rejected('<svg width="16385" height="10"></svg>');
    ok(`<svg viewBox="0 0 10 10">${'a'.repeat(100)}</svg>`);
  });
});
