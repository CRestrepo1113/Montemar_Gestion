# Carpeta `Referencias/` — Insumos del Cliente (Montemar Parfums)

Coloca aquí todo el material original recibido del cliente antes de iniciar la **Fase 0 (Discovery)** en Antigravity. Mantener esta estructura limpia permite que los modelos Gemini analicen la identidad, reglas de negocio y datos reales sin ruido.

## Estructura Estándar

* **`01_Marca_e_Identidad/`**: Logotipos en PNG/SVG (versiones claro/oscuro/isotipo), favicon, manual de marca, códigos hexadecimales de color y tipografías oficiales.
* **`02_Referencias_Visuales/`**: Capturas de pantalla, dashboards, catálogos o interfaces que el cliente indicó como referencia estética (`REF_1.jpg`, `Dashboard_1.png`, etc.).
* **`03_Datos_y_Plantillas/`**: Archivos reales o anonimizados que hoy usa la empresa (hojas de Excel, CSV de inventarios, PDFs de catálogos, boletas, facturas, reportes).
* **`04_Brief_y_Reuniones/`**: Resumen del problema, notas de reuniones con el cliente, transcripciones, listas de requerimientos y acuerdos de alcance.

> [!WARNING]
> **Privacidad de datos:** Si `03_Datos_y_Plantillas/` contiene datos sensibles reales de clientes finales (cédulas, teléfonos reales, información bancaria), agrega esos archivos específicos al `.gitignore` local o utiliza muestras anonimizadas antes de subir el repositorio a GitHub.
