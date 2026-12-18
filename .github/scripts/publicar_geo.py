"""Publica las notas de la Serie GEO en su fecha.

Lee los borradores de la rama borradores-geo y, para cada nota cuya fecha
(hora de Madrid) ya ha llegado y que aún no está en geo/:
  - la copia a geo/ con la fecha en la entradilla,
  - la añade a la sección Serie GEO de pienso.html y al sitemap.
Después actualiza en todas las notas publicadas la lista «La serie»
(solo enlaza lo publicado) y la lista de la nota 1.

Uso: python3 .github/scripts/publicar_geo.py [AAAA-MM-DD]   (fecha opcional, para pruebas)
"""
import datetime as dt, os, re, subprocess, sys
from zoneinfo import ZoneInfo

RAMA = 'origin/borradores-geo'
MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
         'septiembre', 'octubre', 'noviembre', 'diciembre']

# (archivo, fecha, título, resumen para Pienso, texto en la lista de la nota 1)
SERIE = [
    ('tldr.html', '2026-12-09', 'GEO: lo que funciona, lo que es mito y lo que es trampa', None, None),
    ('como-cita-una-ia.html', '2026-12-18', 'Una IA no tiene ranking: tiene probabilidades',
     'De dónde saca una IA a quién cita y por qué medir una vez no sirve.',
     'Cómo decide una plataforma de IA a quién cita, y por qué medir una vez no sirve.'),
    ('mitos.html', '2027-01-08', 'Tres recetas de GEO que no aguantan una prueba',
     'llms.txt, schema y contenido troceado, contrastados con datos.',
     'Los mitos con datos: llms.txt, schema y contenido troceado.'),
    ('plataformas.html', '2027-01-15', 'Lo que dicen Google, OpenAI, Anthropic, Microsoft y Perplexity',
     'Lo que dicen las plataformas en su documentación: déjame entrar y no me engañes.',
     'Qué dicen Google, OpenAI, Anthropic, Microsoft y Perplexity.'),
    ('trampas.html', '2027-01-22', 'El atajo funciona hasta que deja de funcionar',
     'Listas autopromocionales, páginas en masa, menciones fabricadas e instrucciones ocultas.',
     'Las trampas: listas autopromocionales, menciones fabricadas e instrucciones ocultas.'),
    ('medir.html', '2027-01-29', 'Pregúntale por su grupo de control',
     'Un protocolo mínimo para medir y seis preguntas para quien te vende GEO.',
     'Cómo medirlo en serio y cómo evaluar a quien te lo vende.'),
]


def larga(f):
    d = dt.date.fromisoformat(f)
    return f'{d.day} de {MESES[d.month - 1]} de {d.year}'


def corta(f):
    d = dt.date.fromisoformat(f)
    return f'{d.day} {MESES[d.month - 1][:3]} {d.year}'


def leer(p):
    return open(p, encoding='utf-8').read()


def escribir(p, t):
    if not os.path.exists(p) or leer(p) != t:
        open(p, 'w', encoding='utf-8').write(t)
        print('actualizado', p)


hoy = dt.date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else dt.datetime.now(ZoneInfo('Europe/Madrid')).date()

# 1. Publicar lo que toca
for f, fecha, titulo, resumen, _ in SERIE[1:]:
    destino = f'geo/{f}'
    if dt.date.fromisoformat(fecha) > hoy or os.path.exists(destino):
        continue
    html = subprocess.run(['git', 'show', f'{RAMA}:geo/{f}'], check=True, capture_output=True, text=True).stdout
    escribir(destino, html.replace('<!--FECHA-->', f'{larga(fecha)}. '))
    p = leer('pienso.html')
    if f'href="geo/{f}"' not in p:
        li = (f'<li style="display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); column-gap: 24px; padding: 16px 0; border-bottom: 1px solid #E3E3E3">'
              f'<span style="grid-column: 1 / 3; font-size: 14px; color: #6B6B6B">{corta(fecha)}</span>'
              f'<a href="geo/{f}" style="grid-column: 3 / 7; font-weight: 700; text-decoration: none">{titulo}</a>'
              f'<span style="grid-column: 7 / 13; font-size: 15px; color: #3D3D3D">{resumen}</span></li>')
        ancla = p.find('Serie GEO</h2>')
        ul = p.find('<ul ', ancla)
        cierre = p.find('>', ul) + 1
        escribir('pienso.html', p[:cierre] + li + p[cierre:])
    s = leer('sitemap.xml')
    url = f'<url><loc>https://fedeblock.github.io/geo/{f}</loc></url>'
    if url not in s:
        escribir('sitemap.xml', s.replace('<url><loc>https://fedeblock.github.io/geo/tldr.html</loc></url>',
                                          '<url><loc>https://fedeblock.github.io/geo/tldr.html</loc></url>\n' + url))

# 2. Listas de la serie en lo publicado
publicadas = {f for f, *_ in SERIE if os.path.exists(f'geo/{f}')}
for actual, *_ in SERIE:
    if actual not in publicadas:
        continue
    items = []
    for f, fecha, titulo, _, _ in SERIE:
        if f == actual:
            items.append(f'<li><b>{titulo}</b></li>')
        elif f in publicadas:
            items.append(f'<li><a href="{f}">{titulo}</a></li>')
        else:
            items.append(f'<li>{titulo} <span style="color: #6b6b6b">({larga(fecha).rsplit(" de ", 1)[0]})</span></li>')
    bloque = '<!--SERIE-->\n<ol class="serie">\n' + '\n'.join(items) + '\n</ol>\n<!--/SERIE-->'
    # enlace al siguiente capítulo, en cuanto está publicado
    idx = [f for f, *_ in SERIE].index(actual)
    if idx + 1 < len(SERIE):
        f2, fecha2, titulo2, _, _ = SERIE[idx + 1]
        if f2 in publicadas:
            sig = f'<p class="siguiente"><a href="{f2}">Siguiente capítulo: {titulo2} →</a></p>'
        else:
            sig = f'<p class="siguiente" style="color: #6b6b6b">Siguiente capítulo el {larga(fecha2).rsplit(" de ", 1)[0]}: {titulo2}.</p>'
    t = leer(f'geo/{actual}')
    if actual == 'tldr.html':
        items = [(f'<li><a href="{f}">{txt}</a></li>' if f in publicadas else f'<li>{txt}</li>')
                 for f, _, _, _, txt in SERIE[1:]]
        bloque = '<!--SERIE-->\n<ul class="serie">\n' + '\n'.join(items) + '\n</ul>\n<!--/SERIE-->'
    if idx + 1 < len(SERIE):
        bloque = bloque.replace('\n<!--/SERIE-->', '\n' + sig + '\n<!--/SERIE-->')
    escribir(f'geo/{actual}', re.sub(r'<!--SERIE-->.*?<!--/SERIE-->', lambda m: bloque, t, flags=re.S))
