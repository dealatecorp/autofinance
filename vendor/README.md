# PDF export dependencies

The application bundles pdfmake 0.2.20 and its Roboto fonts so PDF downloads work offline, including when opening `index.html` directly.

- `pdfmake.min.js`: https://cdn.jsdelivr.net/npm/pdfmake@0.2.20/build/pdfmake.min.js
- `vfs_fonts.js`: https://cdn.jsdelivr.net/npm/pdfmake@0.2.20/build/vfs_fonts.js
- pdfmake license: `pdfmake.LICENSE` (MIT).
- Roboto font license: `Roboto.LICENSE` (Apache 2.0).

PDFs are created locally in the browser. Customer details are not uploaded to a PDF service.

Run the report regression checks from the project directory with `node --test tests/reports.test.cjs`.
