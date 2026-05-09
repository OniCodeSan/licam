import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown';

describe('renderMarkdown', () => {
  it('renders headings with ids', () => {
    const html = renderMarkdown('# Hello World');
    expect(html).toContain('<h1 id="hello-world"');
    expect(html).toContain('Hello World');
  });

  it('renders fenced code blocks with language attribute', () => {
    const md = '```ts\nconst x = 1;\n```';
    const html = renderMarkdown(md);
    expect(html).toContain('data-lang="ts"');
    expect(html).toContain('const x = 1;');
  });

  it('renders inline code and links', () => {
    const html = renderMarkdown('See `code` and [docs](https://example.com).');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('href="https://example.com"');
  });

  it('renders unordered lists', () => {
    const html = renderMarkdown('- one\n- two\n- three');
    expect(html).toContain('<ul>');
    expect(html).toMatch(/<li>one<\/li>/);
    expect(html).toMatch(/<li>three<\/li>/);
  });

  it('escapes HTML in code blocks', () => {
    const html = renderMarkdown('```\n<script>alert(1)</script>\n```');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('renders tables', () => {
    const md = '| a | b |\n|---|---|\n| 1 | 2 |';
    const html = renderMarkdown(md);
    expect(html).toContain('<table>');
    expect(html).toContain('<th>a</th>');
    expect(html).toContain('<td>2</td>');
  });
});
