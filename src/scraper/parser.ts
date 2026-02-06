// ═══════════════════════════════════════════════════════
// Parser - Extracción y análisis de contenido HTML
// ═══════════════════════════════════════════════════════

import * as cheerio from 'cheerio';
import { ParsedContent } from '../types';
import { chunkText } from '../utils/helpers';
import { createChildLogger } from '../utils/logger';

type $ = ReturnType<typeof cheerio.load>;

const log = createChildLogger({ module: 'parser' });

export class HtmlParser {
  private chunkSize: number;

  constructor(chunkSize = 3000) {
    this.chunkSize = chunkSize;
  }

  /**
   * Parsear HTML completo y extraer contenido estructurado
   */
  parse(html: string, selector?: string): ParsedContent {
    // Detectar contenido Medium embebido en Apollo/GraphQL JSON
    const mediumContent = this.extractMediumApollo(html);
    if (mediumContent) {
      log.info('Detectado contenido Medium (Apollo state), usando parser especializado');
      return mediumContent;
    }

    const $: $ = cheerio.load(html);

    // Limpiar scripts, styles, etc.
    $('script, style, noscript, iframe, svg').remove();

    // Título
    const title = $('title').text().trim()
      || $('h1').first().text().trim()
      || $('meta[property="og:title"]').attr('content')
      || '';

    // Contenido principal
    let bodyElement: ReturnType<$> = $('body');

    if (selector) {
      bodyElement = $(selector) as ReturnType<$>;
    } else {
      // Intentar selectores comunes de contenido principal
      const candidates = [
        $('article').first(),
        $('main').first(),
        $('[role="main"]').first(),
        $('.content, .post-content, .entry-content, .article-body').first(),
      ];
      for (const candidate of candidates) {
        if (candidate.length > 0) {
          bodyElement = candidate;
          break;
        }
      }
    }

    const bodyText = this.extractText(bodyElement, $);

    // Links
    const links: string[] = [];
    $('a[href]').each((_i: number, el: any) => {
      const href = $(el).attr('href');
      if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
        links.push(href);
      }
    });

    // Imágenes
    const images: string[] = [];
    $('img[src]').each((_i: number, el: any) => {
      const src = $(el).attr('src');
      if (src) images.push(src);
    });

    // Headings
    const headings: string[] = [];
    $('h1, h2, h3, h4').each((_i: number, el: any) => {
      const text = $(el).text().trim();
      if (text) headings.push(text);
    });

    // Meta tags
    const meta: Record<string, string> = {};
    $('meta').each((_i: number, el: any) => {
      const name = $(el).attr('name') || $(el).attr('property');
      const content = $(el).attr('content');
      if (name && content) {
        meta[name] = content;
      }
    });

    // Dividir en chunks para LLM
    const chunks = chunkText(bodyText, this.chunkSize);

    log.debug(`Parseado: "${title}" | ${bodyText.length} chars | ${chunks.length} chunks | ${links.length} links`);

    return {
      title,
      body: bodyText,
      links: [...new Set(links)],  // dedup
      images: [...new Set(images)],
      headings,
      meta,
      textLength: bodyText.length,
      chunks,
    };
  }

  /**
   * Extraer texto limpio de un elemento, preservando estructura
   */
  private extractText($el: ReturnType<$>, root: $): string {
    // Reemplazar <br> y bloques con newlines
    $el.find('br').replaceWith('\n');
    $el.find('p, div, li, tr, h1, h2, h3, h4, h5, h6, blockquote').each((_i: number, el: any) => {
      root(el).prepend('\n');
      root(el).append('\n');
    });

    return $el.text()
      .replace(/[\t ]+/g, ' ')         // colapsar espacios
      .replace(/\n{3,}/g, '\n\n')       // máximo 2 newlines
      .trim();
  }

  /**
   * Extraer solo texto de un selector específico
   */
  extractSelector(html: string, selector: string): string {
    const $: $ = cheerio.load(html);
    return $(selector).text().trim();
  }

  /**
   * Extraer tabla como array de objetos
   */
  extractTable(html: string, selector: string): Record<string, string>[] {
    const $: $ = cheerio.load(html);
    const table = $(selector);
    const headers: string[] = [];
    const rows: Record<string, string>[] = [];

    table.find('thead th, thead td, tr:first-child th').each((_i: number, el: any) => {
      headers.push($(el).text().trim());
    });

    table.find('tbody tr, tr:not(:first-child)').each((_i: number, tr: any) => {
      const row: Record<string, string> = {};
      $(tr).find('td').each((j: number, td: any) => {
        const header = headers[j] || `col_${j}`;
        row[header] = $(td).text().trim();
      });
      if (Object.keys(row).length > 0) {
        rows.push(row);
      }
    });

    return rows;
  }

  // ── Medium Apollo State Parser ──────────────────────

  /**
   * Extraer contenido de artículos Medium desde __APOLLO_STATE__ embebido en <script>
   * Medium sirve el artículo como JSON GraphQL en el HTML, no como HTML semántico.
   */
  private extractMediumApollo(html: string): ParsedContent | null {
    // Buscar el JSON de Apollo State
    const apolloMatch = html.match(/window\.__APOLLO_STATE__\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    if (!apolloMatch) return null;

    try {
      const apolloState = JSON.parse(apolloMatch[1]);

      // Extraer párrafos del artículo (Paragraph:xxxx_N)
      const paragraphs: Array<{ type: string; text: string; name: string }> = [];
      let postTitle = '';
      let postId = '';

      for (const [key, value] of Object.entries(apolloState)) {
        const item = value as any;

        // Detectar título del post
        if (key.startsWith('Post:') && item.title) {
          postTitle = item.title;
          postId = key;
        }

        // Recoger párrafos
        if (key.startsWith('Paragraph:') && item.text !== undefined) {
          paragraphs.push({
            type: item.type || 'P',
            text: item.text || '',
            name: item.name || '',
          });
        }
      }

      if (paragraphs.length === 0) return null;

      // Reconstruir el texto del artículo
      const bodyParts: string[] = [];
      const headings: string[] = [];
      const links: string[] = [];

      for (const para of paragraphs) {
        const text = para.text.trim();
        if (!text) continue;

        switch (para.type) {
          case 'H2':
          case 'H3':
          case 'H4':
            headings.push(text);
            bodyParts.push(`\n## ${text}\n`);
            break;
          case 'H1':
            if (text !== postTitle) {
              headings.push(text);
            }
            bodyParts.push(`\n# ${text}\n`);
            break;
          case 'PRE':
            bodyParts.push(`\n\`\`\`\n${text}\n\`\`\`\n`);
            break;
          case 'BQ':
          case 'PQ':
            bodyParts.push(`\n> ${text}\n`);
            break;
          case 'ULI':
            bodyParts.push(`- ${text}`);
            break;
          case 'OLI':
            bodyParts.push(`1. ${text}`);
            break;
          case 'IMG':
            // saltar imágenes sin texto
            break;
          default:
            bodyParts.push(text);
        }
      }

      const body = bodyParts.join('\n\n').trim();

      // Extraer links de markups
      for (const [_key, value] of Object.entries(apolloState)) {
        const item = value as any;
        if (item?.markups && Array.isArray(item.markups)) {
          for (const markup of item.markups) {
            if (markup.href) {
              const href = markup.href.replace(/\\u002F/g, '/');
              links.push(href);
            }
          }
        }
      }

      // Extraer imágenes
      const images: string[] = [];
      for (const [key, value] of Object.entries(apolloState)) {
        if (key.startsWith('ImageMetadata:')) {
          const img = value as any;
          if (img.id) {
            images.push(`https://miro.medium.com/${img.id}`);
          }
        }
      }

      // Extraer meta del Post
      const meta: Record<string, string> = {};
      const postData = apolloState[postId] as any;
      if (postData) {
        if (postData.seoDescription) meta['description'] = postData.seoDescription;
        if (postData.detectedLanguage) meta['language'] = postData.detectedLanguage;
        if (postData.readingTime) meta['readingTime'] = `${Math.ceil(postData.readingTime)} min`;
        if (postData.clapCount) meta['claps'] = String(postData.clapCount);
        if (postData.wordCount) meta['wordCount'] = String(postData.wordCount);
        if (postData.previewContent?.subtitle) meta['subtitle'] = postData.previewContent.subtitle;
      }

      // Título: del Post o del primer H3
      const title = postTitle || headings[0] || '';

      const chunks = chunkText(body, this.chunkSize);

      log.info(`Medium parser: "${title}" | ${body.length} chars | ${paragraphs.length} párrafos | ${links.length} links`);

      return {
        title,
        body,
        links: [...new Set(links)],
        images: [...new Set(images)],
        headings,
        meta,
        textLength: body.length,
        chunks,
      };
    } catch (err) {
      log.warn(`Error parseando Apollo state de Medium: ${err instanceof Error ? err.message : err}`);
      return null;
    }
  }
}
