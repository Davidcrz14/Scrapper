// ═══════════════════════════════════════════════════════
// Tests - HTML Parser
// ═══════════════════════════════════════════════════════

import { HtmlParser } from '../src/scraper/parser';

describe('HtmlParser', () => {
  let parser: HtmlParser;

  beforeEach(() => {
    parser = new HtmlParser(500); // chunks pequeños para tests
  });

  const SAMPLE_HTML = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Página de Prueba</title>
      <meta name="description" content="Una página para testing">
      <meta property="og:title" content="OG Title">
    </head>
    <body>
      <header><nav>Navegación</nav></header>
      <main>
        <article>
          <h1>Título Principal</h1>
          <h2>Subtítulo</h2>
          <p>Este es el primer párrafo con contenido importante sobre tecnología y programación.</p>
          <p>Segundo párrafo con más información sobre el tema principal del artículo.</p>
          <a href="https://enlace1.com">Enlace 1</a>
          <a href="https://enlace2.com">Enlace 2</a>
          <a href="#ancla">Ancla interna</a>
          <img src="https://img.com/foto.jpg" />
          <img src="https://img.com/foto2.png" />
        </article>
      </main>
      <script>console.log('esto no debería aparecer');</script>
      <style>.hidden { display: none; }</style>
    </body>
    </html>
  `;

  it('extrae el título correctamente', () => {
    const result = parser.parse(SAMPLE_HTML);
    expect(result.title).toBe('Página de Prueba');
  });

  it('extrae headings', () => {
    const result = parser.parse(SAMPLE_HTML);
    expect(result.headings).toContain('Título Principal');
    expect(result.headings).toContain('Subtítulo');
  });

  it('extrae links (sin anclas internas)', () => {
    const result = parser.parse(SAMPLE_HTML);
    expect(result.links).toContain('https://enlace1.com');
    expect(result.links).toContain('https://enlace2.com');
    expect(result.links).not.toContain('#ancla');
  });

  it('extrae imágenes', () => {
    const result = parser.parse(SAMPLE_HTML);
    expect(result.images).toContain('https://img.com/foto.jpg');
    expect(result.images).toContain('https://img.com/foto2.png');
  });

  it('extrae meta tags', () => {
    const result = parser.parse(SAMPLE_HTML);
    expect(result.meta['description']).toBe('Una página para testing');
    expect(result.meta['og:title']).toBe('OG Title');
  });

  it('elimina scripts y styles del contenido', () => {
    const result = parser.parse(SAMPLE_HTML);
    expect(result.body).not.toContain('console.log');
    expect(result.body).not.toContain('.hidden');
  });

  it('genera chunks del texto', () => {
    const result = parser.parse(SAMPLE_HTML);
    expect(result.chunks.length).toBeGreaterThanOrEqual(1);
    expect(result.textLength).toBeGreaterThan(0);
  });

  it('usa selector personalizado', () => {
    const result = parser.parse(SAMPLE_HTML, 'article');
    expect(result.body).toContain('primer párrafo');
  });

  it('extrae texto de selector específico', () => {
    const text = parser.extractSelector(SAMPLE_HTML, 'h1');
    expect(text).toBe('Título Principal');
  });

  it('maneja HTML vacío', () => {
    const result = parser.parse('<html><body></body></html>');
    expect(result.title).toBe('');
    expect(result.body).toBe('');
    expect(result.links).toHaveLength(0);
  });

  describe('extractTable', () => {
    const TABLE_HTML = `
      <html><body>
        <table id="datos">
          <thead>
            <tr><th>Nombre</th><th>Edad</th><th>Ciudad</th></tr>
          </thead>
          <tbody>
            <tr><td>Ana</td><td>28</td><td>Madrid</td></tr>
            <tr><td>Luis</td><td>35</td><td>Barcelona</td></tr>
          </tbody>
        </table>
      </body></html>
    `;

    it('extrae tabla como array de objetos', () => {
      const rows = parser.extractTable(TABLE_HTML, '#datos');
      expect(rows).toHaveLength(2);
      expect(rows[0]).toEqual({ Nombre: 'Ana', Edad: '28', Ciudad: 'Madrid' });
      expect(rows[1]).toEqual({ Nombre: 'Luis', Edad: '35', Ciudad: 'Barcelona' });
    });
  });
});
