from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from pathlib import Path


OUT = Path(__file__).with_name('Acta_Conformidad_Sistema_Interno.docx')
TEAL = '0F766E'
INK = '14283D'
MUTED = '526477'
PALE = 'EAF4F3'
GRID = 'CAD8E3'


def shade(cell, color):
    props = cell._tc.get_or_add_tcPr()
    shd = props.find(qn('w:shd'))
    if shd is None:
        shd = OxmlElement('w:shd')
        props.append(shd)
    shd.set(qn('w:fill'), color)


def set_cell_margins(cell, top=95, start=100, bottom=95, end=100):
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    margins = tcPr.first_child_found_in('w:tcMar')
    if margins is None:
        margins = OxmlElement('w:tcMar')
        tcPr.append(margins)
    for edge, value in [('top', top), ('start', start), ('bottom', bottom), ('end', end)]:
        node = margins.find(qn(f'w:{edge}'))
        if node is None:
            node = OxmlElement(f'w:{edge}')
            margins.append(node)
        node.set(qn('w:w'), str(value))
        node.set(qn('w:type'), 'dxa')


def set_cell_border(cell, color=GRID, size='5'):
    tcPr = cell._tc.get_or_add_tcPr()
    borders = tcPr.first_child_found_in('w:tcBorders')
    if borders is None:
        borders = OxmlElement('w:tcBorders')
        tcPr.append(borders)
    for edge in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
        tag = qn(f'w:{edge}')
        element = borders.find(tag)
        if element is None:
            element = OxmlElement(f'w:{edge}')
            borders.append(element)
        element.set(qn('w:val'), 'single')
        element.set(qn('w:sz'), size)
        element.set(qn('w:space'), '0')
        element.set(qn('w:color'), color)


def repeat_table_header(row):
    trPr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement('w:tblHeader')
    tbl_header.set(qn('w:val'), 'true')
    trPr.append(tbl_header)


def keep_row_together(row):
    trPr = row._tr.get_or_add_trPr()
    cant_split = OxmlElement('w:cantSplit')
    trPr.append(cant_split)


def set_font(run, *, size=9.5, bold=False, color=INK, name='Aptos'):
    run.font.name = name
    run._element.rPr.rFonts.set(qn('w:eastAsia'), name)
    run.font.size = Pt(size)
    run.bold = bold
    run.font.color.rgb = RGBColor.from_string(color)


def set_cell_text(cell, text, *, size=9.2, bold=False, color=INK, align=None, font='Aptos'):
    cell.text = ''
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.line_spacing = 1.05
    if align is not None:
        p.alignment = align
    run = p.add_run(text)
    set_font(run, size=size, bold=bold, color=color, name=font)
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
    set_cell_margins(cell)


def set_widths(table, widths):
    table.autofit = False
    for row in table.rows:
        for cell, width in zip(row.cells, widths):
            cell.width = Inches(width)


def add_checklist(doc, rows):
    table = doc.add_table(rows=1, cols=3)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    headers = ('Funcionalidad Entregada', 'Estado', 'Aprobado')
    for i, value in enumerate(headers):
        cell = table.rows[0].cells[i]
        shade(cell, TEAL)
        set_cell_text(cell, value, size=9, bold=True, color='FFFFFF',
                      align=WD_ALIGN_PARAGRAPH.CENTER if i else WD_ALIGN_PARAGRAPH.LEFT)
        set_cell_border(cell, color=TEAL, size='7')
    repeat_table_header(table.rows[0])
    keep_row_together(table.rows[0])
    for description in rows:
        cells = table.add_row().cells
        set_cell_text(cells[0], description, size=9.1)
        set_cell_text(cells[1], 'Operativo', size=9, color=TEAL,
                      align=WD_ALIGN_PARAGRAPH.CENTER)
        set_cell_text(cells[2], '☐', size=15, color=INK, font='Segoe UI Symbol',
                      align=WD_ALIGN_PARAGRAPH.CENTER)
        for cell in cells:
            set_cell_border(cell)
        keep_row_together(table.rows[-1])
    set_widths(table, (5.07, 1.0, 0.95))
    doc.add_paragraph().paragraph_format.space_after = Pt(0)
    return table


def add_section_title(doc, text, subtitle=None):
    p = doc.add_paragraph()
    p.paragraph_format.keep_with_next = True
    p.paragraph_format.space_before = Pt(7)
    p.paragraph_format.space_after = Pt(4)
    r = p.add_run(text)
    set_font(r, size=15, bold=True, color=TEAL)
    if subtitle:
        p2 = doc.add_paragraph()
        p2.paragraph_format.keep_with_next = True
        p2.paragraph_format.space_after = Pt(6)
        p2.paragraph_format.line_spacing = 1.05
        set_font(p2.add_run(subtitle), size=9.4, color=MUTED)


def add_signature_card(cell, name, role, organization):
    cell.text = ''
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
    set_cell_margins(cell, top=130, start=140, bottom=115, end=140)
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(2)
    set_font(p.add_run(name), size=9.5, bold=True, color=INK)
    p = cell.add_paragraph()
    p.paragraph_format.space_after = Pt(0)
    set_font(p.add_run(role), size=8.5, bold=True, color=MUTED)
    if organization:
        p = cell.add_paragraph()
        p.paragraph_format.space_after = Pt(0)
        set_font(p.add_run(organization), size=8.2, color=MUTED)
    p = cell.add_paragraph()
    p.paragraph_format.space_before = Pt(13)
    p.paragraph_format.space_after = Pt(0)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(p.add_run('________________________________'), size=9, color=INK)
    p = cell.add_paragraph()
    p.paragraph_format.space_after = Pt(0)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(p.add_run('Firma'), size=8, color=MUTED)
    set_cell_border(cell, size='5')


login_flujo = [
    'El trabajador ingresa con su correo electrónico y contraseña. El sistema revisa que los datos estén completos, que el correo esté confirmado y que la cuenta se encuentre habilitada para trabajar.',
    'Si la persona olvida su contraseña, puede solicitar el restablecimiento y recibir las instrucciones en su correo.',
    'Cuando la cuenta tiene un horario de acceso definido, el ingreso se habilita dentro del turno correspondiente. La administración puede ingresar sin esa restricción.',
    'Al ingresar, el sistema identifica a la persona y su función para mostrarle las herramientas de trabajo que le corresponden.',
    'El panel principal da la bienvenida con el nombre de la persona y permite acceder a las tareas de ventas o de reparto disponibles para su función.',
    'El personal de caja accede al punto de venta de su local asignado. La administración puede revisar el resumen general y acceder a los puntos de venta de los locales.',
    'El personal de reparto llega directamente a su panel de pedidos para comenzar su jornada.',
    'Al terminar, la persona puede cerrar su sesión; el sistema registra la salida y vuelve a la pantalla de ingreso.',
]

ventas = [
    'La persona de caja trabaja en el punto de venta del local asignado: Almacén Las 4 Esquinas, Chicken Broaster o Caffes Danny.',
    'Antes de comenzar a cobrar, puede abrir la caja e ingresar el efectivo disponible al inicio de la jornada. El sistema muestra si la caja está abierta o cerrada.',
    'La pantalla de venta organiza los artículos que se ofrecen para cobrar en secciones: productos, productos a granel y preparaciones basadas en recetas.',
    'El equipo puede filtrar los artículos por categoría y avanzar por páginas para encontrar con facilidad lo que necesita registrar.',
    'En los artículos a granel, la persona ingresa el monto que desea cobrar y el sistema calcula la cantidad equivalente.',
    'Para las preparaciones basadas en recetas, el equipo puede revisar la preparación y ajustar los ingredientes permitidos antes de agregarlas a la venta.',
    'El carrito permite agregar artículos, cambiar cantidades, quitar elementos y revisar el total calculado automáticamente.',
    'La venta se puede pagar en efectivo, débito o transferencia. En Caffes Danny también están disponibles Junaeb y Pluxe.',
    'Para pagos con débito o transferencia, el sistema exige un total mínimo de $1.000 e informa el mínimo en pantalla.',
    'Para pagos en efectivo, la persona ingresa el monto recibido y el sistema calcula el vuelto. La venta no se confirma si el efectivo ingresado no cubre el total.',
    'Al confirmar el pago, la venta queda registrada con su local, fecha, persona que la realizó, total y forma de pago.',
    'La administración puede consultar el total de ventas y las ventas del día, además de comparar los resultados de los locales y las formas de pago.',
    'Los gráficos de ventas se pueden revisar por día, semana o mes, y filtrar por local y forma de pago.',
    'Se pueden descargar informes en PDF de ventas para un local o para los tres locales, filtrados por día, semana, mes o año.',
    'La administración puede revisar las cajas que siguen abiertas, consultar sus ventas del día y cerrar una caja desde el panel cuando sea necesario.',
    'También puede descargar un informe en PDF del control de cajas, indicando el local y el período que desea consultar.',
    'El personal puede registrar por separado su consumo personal del día, revisar el resumen y firmarlo para confirmar que corresponde a sus consumos.',
]

delivery = [
    'El personal de cocina y de reparto ve los pedidos activos que necesita atender; la lista se actualiza a medida que cambian los pedidos.',
    'Cada pedido muestra un código, los datos disponibles del cliente, el detalle solicitado, la fecha y hora, y el total.',
    'El panel de seguimiento permite ver cuántos pedidos están pendientes y filtrar la lista por estado: pendientes, en preparación, en camino o finalizados.',
    'El equipo puede filtrar los pedidos según sean para reparto a domicilio o para retiro en el local.',
    'Al abrir el detalle, se pueden consultar el teléfono, la dirección cuando corresponde, el contenido del pedido, su total y los datos del repartidor y su vehículo si ya fue asignado.',
    'El personal de cocina puede iniciar la preparación y luego marcar el pedido como listo para su retiro o despacho.',
    'El repartidor puede registrar o editar la patente, marca y color de su vehículo antes de tomar un pedido.',
    'El repartidor puede tomar un pedido pendiente; al hacerlo, el pedido queda asignado a su nombre. Solo puede mantener un pedido en curso a la vez.',
    'Cuando inicia el trayecto, el repartidor marca el pedido como “En camino”; el equipo puede ver el cambio de estado en el seguimiento.',
    'Al entregar el pedido, el repartidor ingresa el código final de cuatro dígitos. Si coincide con el código entregado al cliente, el pedido queda como entregado; si no coincide, puede revisarlo e intentarlo nuevamente.',
    'El seguimiento conserva los cambios de estado junto con la hora y la persona que realizó cada actualización, para que el equipo pueda revisar el avance del pedido.',
]


doc = Document()
section = doc.sections[0]
section.top_margin = Inches(0.56)
section.bottom_margin = Inches(0.58)
section.left_margin = Inches(0.62)
section.right_margin = Inches(0.62)
section.header_distance = Inches(0.25)
section.footer_distance = Inches(0.28)

normal = doc.styles['Normal']
normal.font.name = 'Aptos'
normal._element.rPr.rFonts.set(qn('w:eastAsia'), 'Aptos')
normal.font.size = Pt(9.5)
normal.font.color.rgb = RGBColor.from_string(INK)
normal.paragraph_format.space_after = Pt(4)
normal.paragraph_format.line_spacing = 1.08

header = section.header.paragraphs[0]
header.alignment = WD_ALIGN_PARAGRAPH.RIGHT
set_font(header.add_run('SISTEMA DE CONTROL OPERATIVO Y GESTIÓN DE VENTAS MULTI-LOCAL'), size=7.5, bold=True, color=MUTED)
footer = section.footer.paragraphs[0]
footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
set_font(footer.add_run('Acta de conformidad y recepción · Calama, Chile · 22 de noviembre de 2026'), size=7.5, color=MUTED)

p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
p.paragraph_format.space_after = Pt(3)
set_font(p.add_run('ACTA DE CONFORMIDAD Y RECEPCIÓN DE SOFTWARE'), size=18, bold=True, color=INK)
p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
p.paragraph_format.space_after = Pt(8)
set_font(p.add_run('Sistema de Control Operativo y Gestión de Ventas Multi-Local'), size=11, bold=True, color=TEAL)

meta = doc.add_table(rows=1, cols=2)
meta.alignment = WD_TABLE_ALIGNMENT.CENTER
set_widths(meta, (3.4, 3.4))
for c in meta.rows[0].cells:
    shade(c, PALE)
    set_cell_border(c, color=PALE, size='0')
set_cell_text(meta.cell(0, 0), 'Calama, Chile', size=9.5, bold=True, color=INK)
set_cell_text(meta.cell(0, 1), '22 de noviembre de 2026', size=9.5, bold=True, color=INK, align=WD_ALIGN_PARAGRAPH.RIGHT)

p = doc.add_paragraph()
p.paragraph_format.space_before = Pt(8)
p.paragraph_format.space_after = Pt(4)
set_font(p.add_run('Señora Clarissa Tirado:'), size=10.5, bold=True, color=INK)
p = doc.add_paragraph()
p.paragraph_format.space_after = Pt(5)
set_font(p.add_run('Este documento deja constancia de las funciones de trabajo desarrolladas para usted y su equipo. Nuestro equipo de desarrollo estuvo a cargo exclusivamente del Inicio de Sesión, el flujo posterior al ingreso, el módulo de Ventas y el módulo de Delivery para Almacén Las 4 Esquinas, Chicken Broaster y Caffes Danny.'), size=9.6, color=INK)

add_section_title(doc, '1. Inicio de Sesión y Flujo tras Ingresar', 'Marque cada casilla cuando usted y su equipo hayan revisado la función correspondiente.')
add_checklist(doc, login_flujo)

doc.add_page_break()
add_section_title(doc, '2. Módulo de Ventas', 'Funciones disponibles para la atención diaria y el control de ventas en los locales.')
add_checklist(doc, ventas)

doc.add_page_break()
add_section_title(doc, '3. Módulo de Delivery', 'Funciones para preparar, asignar, seguir y completar los pedidos.')
add_checklist(doc, delivery)

doc.add_page_break()
add_section_title(doc, 'Declaración de conformidad y recepción')
p = doc.add_paragraph()
p.paragraph_format.space_after = Pt(7)
set_font(p.add_run('Yo, doña Clarissa Tirado, en mi calidad de clienta y administradora de Almacén Las 4 Esquinas, Chicken Broaster y Caffes Danny, declaro que he revisado y probado, junto con mi equipo, las funcionalidades de Inicio de Sesión, el flujo posterior al ingreso, Ventas y Delivery descritas en esta acta. Manifiesto estar plenamente satisfecha con su funcionamiento y recibo conforme esta entrega, sin observaciones pendientes respecto del alcance indicado.'), size=9.7, color=INK)
p = doc.add_paragraph()
p.paragraph_format.space_after = Pt(5)
set_font(p.add_run('Firmas de las personas involucradas'), size=13, bold=True, color=TEAL)

firmantes = [
    ('Aracely Barrios', 'Desarrolladora', 'Equipo de Soluciones Tecnológicas'),
    ('Belén Gutiérrez', 'Desarrolladora', 'Equipo de Soluciones Tecnológicas'),
    ('Krishant Aránguiz', 'Desarrolladora', 'Equipo de Soluciones Tecnológicas'),
    ('Clarissa Tirado', 'Clienta / Administradora', 'Almacén Las 4 Esquinas, Chicken Broaster y Caffes Danny'),
    ('Karine Castillo', 'Ejecutiva / Representante Sercotec', ''),
]
table = doc.add_table(rows=3, cols=2)
table.alignment = WD_TABLE_ALIGNMENT.CENTER
set_widths(table, (3.4, 3.4))
for idx, (name, role, organization) in enumerate(firmantes):
    row, col = divmod(idx, 2)
    add_signature_card(table.cell(row, col), name, role, organization)
for c in table.rows[-1].cells:
    if not c.text.strip():
        set_cell_border(c, color='FFFFFF', size='0')

doc.core_properties.title = 'Acta de Conformidad y Recepción de Software'
doc.core_properties.subject = 'Inicio de Sesión, flujo posterior al ingreso, Ventas y Delivery'
doc.core_properties.author = 'Equipo de Soluciones Tecnológicas'
doc.save(OUT)
print(f'Documento creado: {OUT} ({OUT.stat().st_size} bytes)')
